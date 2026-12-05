/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { filters, find, findByPropsLazy } from "@webpack";
import { showToast } from "@webpack/common";

export const logger = new Logger("MultiCall");

// Discord's own actions. Join is the same call userVoiceShow makes.
const VoiceActions = findByPropsLazy("selectVoiceChannel", "selectChannel");

interface AudioActions {
    toggleSelfMute(): void;
    toggleSelfDeaf(): void;
}

// Not used by any upstream plugin, so it is resolved at runtime and the buttons hide when it is missing.
// A miss is retried at most every 30 s, in case the module loads lazily.
let audioActions: AudioActions | null = null;
let lastMiss = 0;

function getAudioActions(): AudioActions | null {
    if (audioActions || Date.now() - lastMiss < 30_000) return audioActions;

    try {
        audioActions = find(filters.byProps("toggleSelfMute", "toggleSelfDeaf"), { isIndirect: true }) ?? null;
    } catch {
        audioActions = null;
    }
    if (!audioActions) lastMiss = Date.now();

    return audioActions;
}

function run(name: string, fn: () => void): boolean {
    try {
        fn();
        return true;
    } catch (e) {
        logger.error(`${name} failed`, e);
        showToast({ text: `MultiCall: ${name} failed, see the console`, variant: "critical" });
        return false;
    }
}

export const canToggleAudio = () => getAudioActions() !== null;

export function joinCall(channelId: string) {
    return run("Join", () => VoiceActions.selectVoiceChannel(channelId));
}

export function leaveCall() {
    return run("Leave", () => VoiceActions.selectVoiceChannel(null));
}

export function toggleMute() {
    return run("Mute", () => getAudioActions()!.toggleSelfMute());
}

export function toggleDeafen() {
    return run("Deafen", () => getAudioActions()!.toggleSelfDeaf());
}
