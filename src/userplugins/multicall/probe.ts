/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Second-connection test. Uses only this client's own Gateway session (no token, no extra login):
// 1. asks the Gateway for a voice state in a second server, exactly like Discord's own join does
// 2. hides the replies for that server from Discord's single-connection stores, so the current call is untouched
// 3. records whether the server kept the first voice state, then leaves the test channel and restores the call

import { filters, find } from "@webpack";
import {
    ChannelStore,
    FluxDispatcher,
    MediaEngineStore,
    PermissionsBits,
    PermissionStore,
    RTCConnectionStore,
    SelectedChannelStore,
    UserStore,
    VoiceStateStore
} from "@webpack/common";

import { joinCall, logger } from "./actions";
import { getChannelRef } from "./observer";
import { channelLabel, evaluateProbe, ProbeObservation, ProbeOutcome, ProbeReport, ProbeTarget } from "./state";

const PROBE_WINDOW_MS = 8000;
const GRACE_MS = 2500;
// GUILD_VOICE, GUILD_STAGE_VOICE
const VOICE_CHANNEL_TYPES = new Set([2, 13]);

interface GatewaySocket {
    voiceStateUpdate(options: { guildId: string | null; channelId: string | null; selfMute: boolean; selfDeaf: boolean; selfVideo: boolean; }): void;
}

interface ActiveProbe {
    socket: GatewaySocket;
    myId: string;
    sessionId: string;
    origin: ProbeTarget;
    target: ProbeTarget;
    start: number;
    observations: ProbeObservation[];
    // the user changed channels in the target server during the test; stop hiding anything
    interrupted: boolean;
}

let active: ActiveProbe | null = null;
let running = false;
const runningListeners = new Set<() => void>();

export const isProbeRunning = () => running;

export function subscribeProbeRunning(listener: () => void) {
    runningListeners.add(listener);
    return () => { runningListeners.delete(listener); };
}

function setRunning(value: boolean) {
    running = value;
    runningListeners.forEach(listener => listener());
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function getGatewaySocket(): GatewaySocket | null {
    try {
        const store = find(filters.byStoreName("GatewayConnectionStore"), { isIndirect: true });
        const socket = store?.getSocket?.();
        // Discord's method takes one options object; a positional signature would send a malformed op 4
        const fn = socket?.voiceStateUpdate;
        return typeof fn === "function" && fn.length <= 1 ? socket : null;
    } catch {
        return null;
    }
}

function sendVoiceState(socket: GatewaySocket, guildId: string | null, channelId: string | null) {
    socket.voiceStateUpdate({
        guildId,
        channelId,
        selfMute: MediaEngineStore.isSelfMute(),
        selfDeaf: MediaEngineStore.isSelfDeaf(),
        selfVideo: false
    });
}

// Returning true cancels the dispatch, so Discord's stores never see the test channel
function interceptor(action: any): boolean {
    const probe = active;
    if (!probe || probe.interrupted) return false;

    try {
        const t = Date.now() - probe.start;
        const targetGuildId = probe.target.guildId;

        if (action?.type === "VOICE_STATE_UPDATES" && Array.isArray(action.voiceStates)) {
            const keep: any[] = [];

            for (const state of action.voiceStates) {
                if (state?.userId !== probe.myId) {
                    keep.push(state);
                    continue;
                }

                const guildId = state.guildId ?? null;
                const channelId = state.channelId ?? null;
                const sameSession = state.sessionId === probe.sessionId;
                probe.observations.push({ t, kind: "state", guildId, channelId, sameSession });

                const ours = sameSession && guildId === targetGuildId;
                if (ours && channelId !== null && channelId !== probe.target.channelId) {
                    probe.interrupted = true;
                    return false;
                }
                if (!ours) keep.push(state);
            }

            if (keep.length === action.voiceStates.length) return false;
            if (keep.length === 0) return true;

            action.voiceStates = keep;
            return false;
        }

        if (action?.type === "VOICE_SERVER_UPDATE") {
            const guildId = action.guildId ?? action.guild_id ?? null;
            if (guildId !== targetGuildId) return false;

            // The voice token in this event is never stored
            probe.observations.push({ t, kind: "server", guildId, channelId: null, sameSession: true, detail: action.endpoint ? "endpoint" : "no endpoint" });
            return true;
        }
    } catch (e) {
        logger.error("Probe interceptor failed", e);
    }

    return false;
}

function getInterceptorList(): unknown[] | null {
    const list = (FluxDispatcher as any)?._interceptors;
    return Array.isArray(list) ? list : null;
}

function installInterceptor(): boolean {
    const list = getInterceptorList();
    if (!list || typeof FluxDispatcher.addInterceptor !== "function") return false;

    if (!list.includes(interceptor)) FluxDispatcher.addInterceptor(interceptor);
    // If Discord wrapped the function we could not remove it later, so refuse to run
    if (list.includes(interceptor)) return true;

    return false;
}

function removeInterceptor() {
    const list = getInterceptorList();
    const index = list?.indexOf(interceptor) ?? -1;
    if (index !== -1) list!.splice(index, 1);
}

// Plugin stop: leave the test channel now, restore the call, and stop hiding events
export function stopProbe() {
    const probe = active;
    active = null;
    removeInterceptor();
    if (!probe || probe.interrupted) return;

    try {
        sendVoiceState(probe.socket, probe.target.guildId, null);
        if (!SelectedChannelStore.getVoiceChannelId()) joinCall(probe.origin.channelId);
    } catch (e) {
        logger.error("Probe cleanup on stop failed", e);
    }
}

function toTarget(channelId: string): ProbeTarget {
    const ref = getChannelRef(channelId);
    return { guildId: ref.guildId, channelId, label: channelLabel(ref) };
}

// null when the channel can be used as a test target
export function probeBlocker(channelId: string): string | null {
    if (running) return "A test is already running";

    const originId = SelectedChannelStore.getVoiceChannelId();
    if (!originId) return "Join a voice channel first";
    if (RTCConnectionStore.getState() !== "RTC_CONNECTED") return "Wait until your call is connected";

    const channel = ChannelStore.getChannel(channelId);
    if (!channel || !VOICE_CHANNEL_TYPES.has(channel.type)) return "Not a server voice channel";

    // Already tested (private call is dropped), and rejoining one can ring its members
    const originGuildId = ChannelStore.getChannel(originId)?.guild_id;
    if (!originGuildId) return "Start from a server voice channel, not a private call";
    if (channel.guild_id === originGuildId) return "Same server as your call";
    if (!PermissionStore.can(PermissionsBits.CONNECT, channel)) return "No permission to join";

    return null;
}

function report(probe: Pick<ActiveProbe, "origin" | "target"> & { observations?: ProbeObservation[]; }, outcome: ProbeOutcome, summary: string, cleanup: string): ProbeReport {
    return {
        at: new Date().toISOString(),
        origin: probe.origin,
        target: probe.target,
        outcome,
        summary,
        cleanup,
        observations: probe.observations ?? []
    };
}

// After leaving the test channel: make sure the server and the client are back in the original call
function restoreOrigin(probe: ActiveProbe, outcome: ProbeOutcome): string {
    const current = SelectedChannelStore.getVoiceChannelId();

    if (!current) {
        return joinCall(probe.origin.channelId)
            ? `Rejoined ${probe.origin.label}.`
            : `Could not rejoin ${probe.origin.label}: rejoin it manually.`;
    }

    // The user moved somewhere else; leave them there
    if (current !== probe.origin.channelId) return "You moved to another channel, so the call was not restored.";

    if (outcome === "single" || outcome === "inconclusive") {
        sendVoiceState(probe.socket, probe.origin.guildId, probe.origin.channelId);
        return `Re-sent your voice state for ${probe.origin.label}.`;
    }

    return `${probe.origin.label} was kept.`;
}

export async function runSecondConnectionProbe(targetChannelId: string): Promise<ProbeReport> {
    let probe: ActiveProbe | null = null;

    try {
        const originId = SelectedChannelStore.getVoiceChannelId();
        const base = {
            origin: originId ? toTarget(originId) : { guildId: null, channelId: "", label: "no call" },
            target: toTarget(targetChannelId)
        };
        const nothingSent = "Nothing was sent.";

        const blocker = probeBlocker(targetChannelId);
        if (blocker || !originId) return report(base, "aborted", blocker ?? "Join a voice channel first", nothingSent);

        const myId = UserStore.getCurrentUser()?.id;
        // Compared only for equality inside the interceptor, never stored or shown
        const sessionId = myId ? VoiceStateStore.getVoiceStateForChannel(originId, myId)?.sessionId : null;
        if (!myId || !sessionId) return report(base, "aborted", "Could not identify this client's voice session", nothingSent);

        const socket = getGatewaySocket();
        if (!socket) return report(base, "aborted", "Discord's Gateway socket was not found in this client build", nothingSent);
        if (!installInterceptor()) return report(base, "aborted", "Discord's dispatcher interceptor API was not found in this client build", nothingSent);

        probe = { ...base, socket, myId, sessionId, start: Date.now(), observations: [], interrupted: false };
        active = probe;
        setRunning(true);

        sendVoiceState(socket, base.target.guildId, base.target.channelId);
        await sleep(PROBE_WINDOW_MS);
        if (active !== probe) return report(probe, "aborted", "Stopped because MultiCall was disabled.", `Left ${base.target.label}.`);

        if (probe.interrupted) {
            return report(probe, "aborted", "You changed voice channels in the test server during the test.", "Your new channel was left as is.");
        }

        const rtcState = RTCConnectionStore.getState();
        const healthy = rtcState === "RTC_CONNECTED" && SelectedChannelStore.getVoiceChannelId() === originId;
        probe.observations.push({ t: Date.now() - probe.start, kind: "origin-check", guildId: base.origin.guildId, channelId: originId, sameSession: true, detail: rtcState });

        const { outcome, summary } = evaluateProbe(base.origin, base.target, probe.observations, healthy);

        // Always leave: a misread "single" must not strand you in the test channel
        sendVoiceState(socket, base.target.guildId, null);
        await sleep(GRACE_MS);
        if (active !== probe) return report(probe, outcome, summary, `Left ${base.target.label}. MultiCall was disabled before the call was checked.`);

        return report(probe, outcome, summary, `Left ${base.target.label}. ${restoreOrigin(probe, outcome)}`);
    } catch (e) {
        logger.error("Second-connection test failed", e);
        if (!probe) return report({ origin: { guildId: null, channelId: "", label: "your call" }, target: { guildId: null, channelId: targetChannelId, label: "target" } }, "aborted", `The test failed before sending anything: ${String(e)}`, "Nothing was sent.");

        let cleanup = "Tried to leave the test channel and restore the call.";
        try {
            sendVoiceState(probe.socket, probe.target.guildId, null);
            await sleep(GRACE_MS);
            cleanup = `Left ${probe.target.label}. ${restoreOrigin(probe, "inconclusive")}`;
        } catch { }

        return report(probe, "aborted", `The test failed: ${String(e)}`, cleanup);
    } finally {
        if (probe && active === probe) {
            active = null;
            removeInterceptor();
        }
        if (probe) setRunning(false);
    }
}
