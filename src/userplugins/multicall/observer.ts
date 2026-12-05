/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { FluxStore } from "@vencord/discord-types";
import {
    ChannelStore,
    GuildStore,
    MediaEngineStore,
    RTCConnectionStore,
    SelectedChannelStore,
    UserStore,
    VoiceStateStore
} from "@webpack/common";

import {
    AccountConnection,
    ActiveCall,
    ChannelRef,
    EngineConnectionInfo,
    HubSnapshot,
    OwnVoiceStateInfo,
    Participant,
    phaseFromRtcState,
    sortConnections
} from "./state";

export function getChannelRef(channelId: string): ChannelRef {
    const channel = ChannelStore.getChannel(channelId);
    const guildId = channel?.guild_id ?? null;
    const guildName = guildId ? GuildStore.getGuild(guildId)?.name ?? "Unknown server" : "Direct call";

    return {
        channelId,
        guildId,
        guildName,
        channelName: channel?.name || "Private call"
    };
}

function getParticipants(channelId: string): Participant[] {
    const states = VoiceStateStore.getVoiceStatesForChannel(channelId) ?? {};

    return Object.values(states).map(state => {
        const user = UserStore.getUser(state.userId);
        return {
            id: state.userId,
            name: user?.globalName ?? user?.username ?? state.userId,
            muted: !!(state.mute || state.selfMute),
            deafened: !!(state.deaf || state.selfDeaf)
        };
    });
}

function getActiveCall(): ActiveCall | null {
    const channelId = SelectedChannelStore.getVoiceChannelId();
    if (!channelId) return null;

    const ping = RTCConnectionStore.getAveragePing();
    const rtcState = RTCConnectionStore.getState();

    return {
        ...getChannelRef(channelId),
        phase: phaseFromRtcState(rtcState),
        rtcState,
        quality: RTCConnectionStore.getQuality(),
        avgPing: Number.isFinite(ping) ? Math.round(ping) : null,
        selfMute: MediaEngineStore.isSelfMute(),
        selfDeaf: MediaEngineStore.isSelfDeaf(),
        participants: getParticipants(channelId)
    };
}

function getRejoinTarget(active: ActiveCall | null): ChannelRef | null {
    if (active && active.phase !== "disconnected") return null;

    const channelId = RTCConnectionStore.getRemoteDisconnectVoiceChannelId()
        ?? RTCConnectionStore.getLastSessionVoiceChannelId();

    return channelId ? getChannelRef(channelId) : null;
}

function getOwnVoiceStates(): OwnVoiceStateInfo[] {
    try {
        const myId = UserStore.getCurrentUser()?.id;
        if (!myId) return [];

        const result: OwnVoiceStateInfo[] = [];

        for (const [groupKey, group] of Object.entries(VoiceStateStore.getAllVoiceStates())) {
            const state = group?.[myId];
            if (!state?.channelId) continue;

            const guildId = state.guildId ?? (groupKey === "@me" ? null : groupKey);

            result.push({
                guildId,
                channelId: state.channelId,
                // Discord's own per-guild lookup for this client's connection; no session or auth data is read
                thisClient: VoiceStateStore.getCurrentClientVoiceChannelId(guildId) === state.channelId
            });
        }

        return result;
    } catch {
        return [];
    }
}

function getEngineConnections(): EngineConnectionInfo[] | null {
    try {
        const connections = MediaEngineStore.getMediaEngine()?.connections;
        if (!connections) return null;

        return [...connections].map(c => ({
            context: c.context,
            connectionState: c.connectionState,
            destroyed: !!c.destroyed,
            selfMute: !!c.selfMute,
            selfDeaf: !!c.selfDeaf
        }));
    } catch {
        return null;
    }
}

export function buildSnapshot(): HubSnapshot {
    const active = getActiveCall();

    return {
        active,
        rejoin: getRejoinTarget(active),
        ownVoiceStates: getOwnVoiceStates(),
        engineConnections: getEngineConnections()
    };
}

// Every voice state of this account across all its sessions. VoiceStateStore holds one state per (guild, user)
export function getAccountConnections(): AccountConnection[] {
    try {
        const myId = UserStore.getCurrentUser()?.id;
        if (!myId) return [];

        const result: AccountConnection[] = [];

        for (const [groupKey, group] of Object.entries(VoiceStateStore.getAllVoiceStates())) {
            const state = group?.[myId];
            if (!state?.channelId) continue;

            const guildId = state.guildId ?? (groupKey === "@me" ? null : groupKey);

            result.push({
                ...getChannelRef(state.channelId),
                thisClient: VoiceStateStore.getCurrentClientVoiceChannelId(guildId) === state.channelId,
                selfMute: !!state.selfMute,
                selfDeaf: !!state.selfDeaf,
                serverMute: !!state.mute,
                serverDeaf: !!state.deaf,
                participantCount: getLiveParticipantCount(state.channelId)
            });
        }

        return sortConnections(result);
    } catch {
        return [];
    }
}

export function getLiveParticipantCount(channelId: string): number {
    return Object.keys(VoiceStateStore.getVoiceStatesForChannel(channelId) ?? {}).length;
}

export interface ChannelRow extends ChannelRef {
    count: number;
}

export function describeChannels(channelIds: string[]): ChannelRow[] {
    return channelIds.map(id => ({ ...getChannelRef(id), count: getLiveParticipantCount(id) }));
}

// The common stores are assigned once Discord loads, after this module is evaluated, so build the lists on first use
let channelRowStores: FluxStore[] | undefined;
let hubStores: FluxStore[] | undefined;

export function getChannelRowStores(): FluxStore[] {
    return channelRowStores ??= [VoiceStateStore, ChannelStore, GuildStore];
}

export function getHubStores(): FluxStore[] {
    return hubStores ??= [
        VoiceStateStore,
        SelectedChannelStore,
        RTCConnectionStore,
        MediaEngineStore,
        UserStore,
        ChannelStore,
        GuildStore
    ];
}
