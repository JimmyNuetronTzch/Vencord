/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin from "@utils/types";
import { closeModal, openModal, SelectedChannelStore } from "@webpack/common";

import { logger } from "./actions";
import { clearProbeLog, Dashboard } from "./Dashboard";
import { getChannelRef } from "./observer";
import { stopProbe } from "./probe";
import { settings } from "./settings";
import { addRecent, channelLabel } from "./state";

let modalKey: string | undefined;
let lastVoiceChannelId: string | null = null;

// Records a recent call when the selected voice channel changes. Only the typed store API is used.
function onVoiceSelectionChange() {
    try {
        const channelId = SelectedChannelStore.getVoiceChannelId() ?? null;
        if (channelId === lastVoiceChannelId) return;

        lastVoiceChannelId = channelId;
        if (!channelId) return;

        const { store } = settings;
        store.recentCalls = addRecent(
            store.recentCalls,
            { channelId, label: channelLabel(getChannelRef(channelId)), at: Date.now() },
            store.maxRecentCalls
        );
    } catch (e) {
        logger.error("Failed to record recent call", e);
    }
}

function closeDashboard() {
    if (modalKey) closeModal(modalKey);
    modalKey = undefined;
}

function openDashboard() {
    closeDashboard();

    const key = openModal(
        props => (
            <ErrorBoundary>
                <Dashboard {...props} />
            </ErrorBoundary>
        ),
        { onCloseCallback: () => { if (modalKey === key) modalKey = undefined; } }
    );
    modalKey = key;
}

export default definePlugin({
    name: "MultiCall",
    description: "Manage every voice connection of your account (this client and your other sessions) from one dashboard, and test whether Discord allows a second connection on this client.",
    authors: [{ name: "MultiCall contributors", id: 0n }],
    tags: ["Voice", "Utility"],
    settings,

    toolboxActions: {
        "Open MultiCall": openDashboard
    },

    start() {
        lastVoiceChannelId = SelectedChannelStore.getVoiceChannelId() ?? null;
        SelectedChannelStore.addChangeListener(onVoiceSelectionChange);
    },

    stop() {
        SelectedChannelStore.removeChangeListener(onVoiceSelectionChange);
        lastVoiceChannelId = null;
        stopProbe();
        closeDashboard();
        clearProbeLog();
    }
});
