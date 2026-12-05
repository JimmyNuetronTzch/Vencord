/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    AccountConnection,
    addRecent,
    appendProbe,
    assessConcurrency,
    channelLabel,
    connectionFlags,
    evaluateProbe,
    HubSnapshot,
    isSaved,
    makeProbeEntry,
    phaseFromRtcState,
    ProbeObservation,
    sortConnections,
    toggleSaved
} from "./state";

const base: HubSnapshot = { active: null, rejoin: null, ownVoiceStates: [], engineConnections: [] };

const conn = (over: Partial<NonNullable<HubSnapshot["engineConnections"]>[number]> = {}) => ({
    context: "default",
    connectionState: "CONNECTED",
    destroyed: false,
    selfMute: false,
    selfDeaf: false,
    ...over
});

test("phaseFromRtcState maps every documented state", () => {
    assert.equal(phaseFromRtcState("RTC_CONNECTED"), "connected");
    for (const s of ["AWAITING_ENDPOINT", "AUTHENTICATING", "CONNECTING", "RTC_CONNECTING", "ICE_CHECKING", "DTLS_CONNECTING"]) {
        assert.equal(phaseFromRtcState(s), "connecting", s);
    }
    assert.equal(phaseFromRtcState("NO_ROUTE"), "problem");
    assert.equal(phaseFromRtcState("RTC_DISCONNECTED"), "problem");
    assert.equal(phaseFromRtcState("DISCONNECTED"), "disconnected");
    assert.equal(phaseFromRtcState(undefined), "disconnected");
    assert.equal(phaseFromRtcState("SOMETHING_NEW"), "disconnected");
});

test("addRecent moves duplicates to the front and caps the list", () => {
    let list = addRecent([], { channelId: "1", label: "a", at: 1 }, 2);
    list = addRecent(list, { channelId: "2", label: "b", at: 2 }, 2);
    list = addRecent(list, { channelId: "1", label: "a", at: 3 }, 2);
    assert.deepEqual(list.map(c => c.channelId), ["1", "2"]);
    list = addRecent(list, { channelId: "3", label: "c", at: 4 }, 2);
    assert.deepEqual(list.map(c => c.channelId), ["3", "1"]);
    assert.deepEqual(addRecent(list, { channelId: "9", label: "z", at: 5 }, 0), []);
});

test("toggleSaved adds then removes", () => {
    const call = { channelId: "1", label: "a" };
    const once = toggleSaved([], call);
    assert.equal(isSaved(once, "1"), true);
    assert.deepEqual(toggleSaved(once, call), []);
});

// Vencord hands plugins its settings arrays as proxies. Electron's IPC cannot clone a proxy, so storing one breaks every
// later settings save
const proxied = <T extends object>(list: T[]) => new Proxy(list.map(e => new Proxy(e, {})), {});

test("addRecent returns entries IPC can clone when given settings proxies", () => {
    const list = addRecent(proxied([{ channelId: "1", label: "a", at: 1 }]), { channelId: "2", label: "b", at: 2 }, 8);
    assert.doesNotThrow(() => structuredClone(list));
});

test("toggleSaved returns entries IPC can clone when given settings proxies", () => {
    const saved = proxied([{ channelId: "1", label: "a" }, { channelId: "2", label: "b" }]);
    assert.doesNotThrow(() => structuredClone(toggleSaved(saved, { channelId: "3", label: "c" })));
    assert.doesNotThrow(() => structuredClone(toggleSaved(saved, { channelId: "1", label: "a" })));
});

test("assessConcurrency: none, single, multiple", () => {
    assert.equal(assessConcurrency(base).level, "none");

    assert.equal(
        assessConcurrency({ ...base, ownVoiceStates: [{ guildId: "g", channelId: "c", thisClient: true }], engineConnections: [conn()] }).level,
        "single"
    );

    const two = assessConcurrency({
        ...base,
        ownVoiceStates: [
            { guildId: "g1", channelId: "c1", thisClient: true },
            { guildId: "g2", channelId: "c2", thisClient: true }
        ],
        engineConnections: [conn(), conn()]
    });
    assert.equal(two.level, "multiple");
    assert.equal(two.voiceStatesThisClient, 2);
    assert.equal(two.engineVoiceConnections, 2);
});

test("assessConcurrency ignores other sessions, destroyed and stream connections", () => {
    const result = assessConcurrency({
        ...base,
        ownVoiceStates: [
            { guildId: "g1", channelId: "c1", thisClient: true },
            { guildId: "g2", channelId: "c2", thisClient: false }
        ],
        engineConnections: [conn(), conn({ destroyed: true }), conn({ context: "stream" })]
    });
    assert.equal(result.level, "single");
    assert.equal(result.engineVoiceConnections, 1);
});

test("assessConcurrency tolerates an unreadable engine", () => {
    const result = assessConcurrency({ ...base, engineConnections: null, ownVoiceStates: [{ guildId: null, channelId: "c", thisClient: true }] });
    assert.equal(result.engineVoiceConnections, null);
    assert.equal(result.level, "single");
});

test("probe entries are capped and carry no extra fields", () => {
    let log = [] as ReturnType<typeof makeProbeEntry>[];
    for (let i = 0; i < 25; i++) log = appendProbe(log, makeProbeEntry(base, `n${i}`, "t"), 20);
    assert.equal(log.length, 20);
    assert.equal(log[0].note, "n5");
    assert.deepEqual(Object.keys(log[0]).sort(), ["assessment", "at", "engineConnections", "note", "ownVoiceStates"]);
});

test("channelLabel handles server and direct calls", () => {
    assert.equal(channelLabel({ guildId: "1", guildName: "S", channelName: "vc" }), "S › vc");
    assert.equal(channelLabel({ guildId: null, guildName: "Direct call", channelName: "Private call" }), "Private call");
});

const origin = { guildId: "gA", channelId: "cA", label: "A" };
const target = { guildId: "gB", channelId: "cB", label: "B" };
const state = (guildId: string | null, channelId: string | null, sameSession = true, t = 100): ProbeObservation =>
    ({ t, kind: "state", guildId, channelId, sameSession });
const server = (guildId: string): ProbeObservation => ({ t: 150, kind: "server", guildId, channelId: null, sameSession: true });

test("evaluateProbe: server keeps both voice states -> multi", () => {
    assert.equal(evaluateProbe(origin, target, [state("gB", "cB"), server("gB")], true).outcome, "multi");
});

test("evaluateProbe: origin removed for this session -> single", () => {
    assert.equal(evaluateProbe(origin, target, [state("gA", null), state("gB", "cB"), server("gB")], true).outcome, "single");
});

test("evaluateProbe: target granted but origin media dropped -> single", () => {
    assert.equal(evaluateProbe(origin, target, [state("gB", "cB"), server("gB")], false).outcome, "single");
});

test("evaluateProbe: other sessions of the account are ignored", () => {
    const obs = [state("gA", null, false), state("gB", "cB"), server("gB")];
    assert.equal(evaluateProbe(origin, target, obs, true).outcome, "multi");
    assert.equal(evaluateProbe(origin, target, [state("gB", "cB", false), server("gB")], true).outcome, "inconclusive");
});

test("evaluateProbe: partial and empty responses", () => {
    assert.equal(evaluateProbe(origin, target, [state("gB", "cB")], true).outcome, "inconclusive");
    assert.equal(evaluateProbe(origin, target, [server("gB")], true).outcome, "inconclusive");
    assert.equal(evaluateProbe(origin, target, [], false).outcome, "inconclusive");
    assert.equal(evaluateProbe(origin, target, [server("gOther")], true).outcome, "no-response");
    assert.equal(evaluateProbe(origin, target, [], true).outcome, "no-response");
});

test("evaluateProbe: a DM-call origin (guildId null) is tracked", () => {
    const dm = { guildId: null, channelId: "dm", label: "DM" };
    assert.equal(evaluateProbe(dm, target, [state(null, null), state("gB", "cB"), server("gB")], true).outcome, "single");
});

const connection = (over: Partial<AccountConnection>): AccountConnection => ({
    channelId: "c", guildId: "g", guildName: "S", channelName: "vc",
    thisClient: false, selfMute: false, selfDeaf: false, serverMute: false, serverDeaf: false, participantCount: 1,
    ...over
});

test("sortConnections puts this client first, then by label", () => {
    const sorted = sortConnections([
        connection({ channelId: "1", guildName: "Zeta" }),
        connection({ channelId: "2", guildName: "Alpha" }),
        connection({ channelId: "3", guildName: "Mid", thisClient: true })
    ]);
    assert.deepEqual(sorted.map(c => c.channelId), ["3", "2", "1"]);
});

test("connectionFlags prefers server flags over self flags", () => {
    assert.equal(connectionFlags(connection({})), "mic live");
    assert.equal(connectionFlags(connection({ selfMute: true })), "muted");
    assert.equal(connectionFlags(connection({ selfMute: true, serverMute: true, selfDeaf: true })), "server muted, deafened");
});
