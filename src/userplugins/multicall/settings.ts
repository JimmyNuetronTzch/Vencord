/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { makeRange, OptionType } from "@utils/types";

import { ProbeReport, RecentCall, SavedCall } from "./state";

export const settings = definePluginSettings({
    lastProbe: {
        type: OptionType.CUSTOM,
        default: null as ProbeReport | null
    },
    savedCalls: {
        type: OptionType.CUSTOM,
        default: [] as SavedCall[]
    },
    recentCalls: {
        type: OptionType.CUSTOM,
        default: [] as RecentCall[]
    },
    maxRecentCalls: {
        type: OptionType.SLIDER,
        description: "How many recently joined voice channels to remember",
        markers: makeRange(3, 15, 1),
        default: 8,
        stickToMarkers: true
    },
    showDiagnostics: {
        type: OptionType.BOOLEAN,
        description: "Show the read-only feasibility probe in the Call Hub",
        default: true
    }
});
