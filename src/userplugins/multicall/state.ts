/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Pure data model and helpers. No Discord or webpack imports so it can be unit tested with node:test.

export type Phase = "connected" | "connecting" | "problem" | "disconnected";

export interface Participant {
    id: string;
    name: string;
    muted: boolean;
    deafened: boolean;
}

export interface ChannelRef {
    channelId: string;
    guildId: string | null;
    guildName: string;
    channelName: string;
}

export interface ActiveCall extends ChannelRef {
    phase: Phase;
    rtcState: string;
    quality: string;
    avgPing: number | null;
    selfMute: boolean;
    selfDeaf: boolean;
    participants: Participant[];
}

export interface SavedCall {
    channelId: string;
    label: string;
}

export interface RecentCall extends SavedCall {
    at: number;
}

export interface EngineConnectionInfo {
    context: string;
    connectionState: string;
    destroyed: boolean;
    selfMute: boolean;
    selfDeaf: boolean;
}

export interface OwnVoiceStateInfo {
    guildId: string | null;
    channelId: string;
    // true when the voice state belongs to this client's own Gateway session
    thisClient: boolean;
}

export interface HubSnapshot {
    active: ActiveCall | null;
    // channel the client was last disconnected from, offered for a manual rejoin
    rejoin: ChannelRef | null;
    ownVoiceStates: OwnVoiceStateInfo[];
    // null when the media engine could not be read
    engineConnections: EngineConnectionInfo[] | null;
}

export type ConcurrencyLevel = "none" | "single" | "multiple";

export interface ConcurrencyAssessment {
    level: ConcurrencyLevel;
    voiceStatesThisClient: number;
    engineVoiceConnections: number | null;
}

export interface ProbeEntry {
    at: string;
    note: string;
    assessment: ConcurrencyAssessment;
    ownVoiceStates: OwnVoiceStateInfo[];
    engineConnections: EngineConnectionInfo[] | null;
}

const CONNECTING_STATES = new Set([
    "AWAITING_ENDPOINT",
    "AUTHENTICATING",
    "CONNECTING",
    "RTC_CONNECTING",
    "ICE_CHECKING",
    "DTLS_CONNECTING"
]);

const PROBLEM_STATES = new Set(["NO_ROUTE", "RTC_DISCONNECTED"]);

export function phaseFromRtcState(state: string | undefined | null): Phase {
    if (state === "RTC_CONNECTED") return "connected";
    if (state && CONNECTING_STATES.has(state)) return "connecting";
    if (state && PROBLEM_STATES.has(state)) return "problem";
    return "disconnected";
}

export function phaseLabel(phase: Phase): string {
    switch (phase) {
        case "connected": return "Connected";
        case "connecting": return "Connecting";
        case "problem": return "Connection problem";
        default: return "Disconnected";
    }
}

export function channelLabel(ref: Pick<ChannelRef, "guildId" | "guildName" | "channelName">): string {
    return ref.guildId ? `${ref.guildName} › ${ref.channelName}` : ref.channelName;
}

export function snapshotKey(snapshot: HubSnapshot): string {
    return JSON.stringify(snapshot);
}

// Lists arrive as Vencord settings proxies, which Electron's IPC cannot clone. Storing one makes every later settings
// save fail, so only plain copies go back into settings
const copy = <T extends object>(entry: T): T => ({ ...entry });

export function addRecent(list: RecentCall[], entry: RecentCall, max: number): RecentCall[] {
    return [entry, ...list.filter(c => c.channelId !== entry.channelId)].slice(0, Math.max(0, max)).map(copy);
}

export function isSaved(list: SavedCall[], channelId: string): boolean {
    return list.some(c => c.channelId === channelId);
}

export function toggleSaved(list: SavedCall[], call: SavedCall): SavedCall[] {
    return (isSaved(list, call.channelId)
        ? list.filter(c => c.channelId !== call.channelId)
        : [...list, call]
    ).map(copy);
}

export function assessConcurrency(snapshot: HubSnapshot): ConcurrencyAssessment {
    const voiceStatesThisClient = snapshot.ownVoiceStates.filter(v => v.thisClient).length;
    const engineVoiceConnections = snapshot.engineConnections
        ? snapshot.engineConnections.filter(c => c.context === "default" && !c.destroyed).length
        : null;

    const total = Math.max(voiceStatesThisClient, engineVoiceConnections ?? 0);
    const level: ConcurrencyLevel = total > 1 ? "multiple" : total === 1 || snapshot.active ? "single" : "none";

    return { level, voiceStatesThisClient, engineVoiceConnections };
}

export function makeProbeEntry(snapshot: HubSnapshot, note: string, at: string): ProbeEntry {
    return {
        at,
        note,
        assessment: assessConcurrency(snapshot),
        ownVoiceStates: snapshot.ownVoiceStates,
        engineConnections: snapshot.engineConnections
    };
}

export function appendProbe(log: ProbeEntry[], entry: ProbeEntry, max = 20): ProbeEntry[] {
    return [...log, entry].slice(-max);
}

// One live voice state of the current account, from this client or another session (phone, PTB, browser...)
export interface AccountConnection extends ChannelRef {
    thisClient: boolean;
    selfMute: boolean;
    selfDeaf: boolean;
    serverMute: boolean;
    serverDeaf: boolean;
    participantCount: number;
}

export function sortConnections(list: AccountConnection[]): AccountConnection[] {
    return [...list].sort((a, b) =>
        Number(b.thisClient) - Number(a.thisClient) || channelLabel(a).localeCompare(channelLabel(b))
    );
}

export function connectionFlags(c: Pick<AccountConnection, "selfMute" | "selfDeaf" | "serverMute" | "serverDeaf">): string {
    const flags = [
        c.serverMute ? "server muted" : c.selfMute && "muted",
        c.serverDeaf ? "server deafened" : c.selfDeaf && "deafened"
    ].filter(Boolean);
    return flags.length ? flags.join(", ") : "mic live";
}

// Second-connection test: asks the Gateway for a voice state in a second server on this same session

export type ProbeOutcome = "multi" | "single" | "inconclusive" | "no-response" | "aborted";

export interface ProbeTarget {
    guildId: string | null;
    channelId: string;
    label: string;
}

export interface ProbeObservation {
    // ms since the request was sent
    t: number;
    kind: "state" | "server" | "origin-check";
    guildId: string | null;
    channelId: string | null;
    // state events only: belongs to this client's voice session. Session ids themselves are never stored
    sameSession: boolean;
    detail?: string;
}

export interface ProbeReport {
    at: string;
    origin: ProbeTarget;
    target: ProbeTarget;
    outcome: ProbeOutcome;
    summary: string;
    cleanup: string;
    observations: ProbeObservation[];
}

export function evaluateProbe(
    origin: ProbeTarget,
    target: ProbeTarget,
    observations: ProbeObservation[],
    originHealthyAtEnd: boolean
): { outcome: ProbeOutcome; summary: string; } {
    const own = observations.filter(o => o.kind === "state" && o.sameSession);
    const originLeft = own.some(o => o.guildId === origin.guildId && o.channelId !== origin.channelId);
    const targetJoined = own.some(o => o.guildId === target.guildId && o.channelId === target.channelId);
    const targetServer = observations.some(o => o.kind === "server" && o.guildId === target.guildId);

    if (originLeft || (targetJoined && !originHealthyAtEnd)) {
        return {
            outcome: "single",
            summary: `Discord moved this session out of ${origin.label} when ${target.label} was requested. One session holds one voice connection.`
        };
    }

    if (targetJoined && targetServer) {
        return {
            outcome: "multi",
            summary: `Discord granted a voice state and a voice server in ${target.label} while ${origin.label} stayed connected. A second connection is allowed at the Gateway level on this session.`
        };
    }

    if (targetJoined || targetServer || !originHealthyAtEnd) {
        return {
            outcome: "inconclusive",
            summary: `Partial response (voice state: ${targetJoined ? "yes" : "no"}, voice server: ${targetServer ? "yes" : "no"}, ${origin.label} still connected: ${originHealthyAtEnd ? "yes" : "no"}). Run the test again.`
        };
    }

    return {
        outcome: "no-response",
        summary: `Discord sent nothing for ${target.label}. The request was ignored or took too long.`
    };
}

export function probeOutcomeLabel(outcome: ProbeOutcome): string {
    switch (outcome) {
        case "multi": return "Second connection allowed";
        case "single": return "One connection per session";
        case "inconclusive": return "Inconclusive";
        case "no-response": return "No response";
        default: return "Did not complete";
    }
}
