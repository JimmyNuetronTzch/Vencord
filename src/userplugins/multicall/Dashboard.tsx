/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 MultiCall contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { copyWithToast } from "@utils/discord";
import { RenderModalProps } from "@vencord/discord-types";
import { Modal, useEffect, useState, useStateFromStores } from "@webpack/common";

import { canToggleAudio, joinCall, leaveCall, toggleDeafen, toggleMute } from "./actions";
import { buildSnapshot, ChannelRow, describeChannels, getAccountConnections, getChannelRef, getChannelRowStores, getHubStores } from "./observer";
import { isProbeRunning, probeBlocker, runSecondConnectionProbe, subscribeProbeRunning } from "./probe";
import { settings } from "./settings";
import {
    appendProbe,
    assessConcurrency,
    channelLabel,
    connectionFlags,
    HubSnapshot,
    isSaved,
    makeProbeEntry,
    Phase,
    phaseLabel,
    ProbeEntry,
    ProbeOutcome,
    probeOutcomeLabel,
    snapshotKey,
    toggleSaved
} from "./state";

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

let probeLog: ProbeEntry[] = [];

export function clearProbeLog() {
    probeLog = [];
}

const PHASE_COLOR: Record<Phase, string> = {
    connected: "var(--status-positive)",
    connecting: "var(--status-warning)",
    problem: "var(--status-danger)",
    disconnected: "var(--text-muted)"
};

const OUTCOME_VARIANT: Record<ProbeOutcome, "success" | "warning" | "danger" | "info"> = {
    "multi": "success",
    "single": "warning",
    "inconclusive": "info",
    "no-response": "info",
    "aborted": "danger"
};

function Banner({ variant, title, children }: { variant: "success" | "warning" | "danger" | "info"; title: string; children: string; }) {
    return (
        <Card variant={variant}>
            <Flex flexDirection="column" gap="0.5em">
                <Heading>{title}</Heading>
                <Paragraph>{children}</Paragraph>
            </Flex>
        </Card>
    );
}

function BannerCard() {
    const { lastProbe } = settings.use(["lastProbe"]);

    if (lastProbe?.outcome === "multi") {
        return (
            <Banner variant={OUTCOME_VARIANT.multi} title="Discord accepted a second call on this client">
                In the last test Discord let this client join a second server's voice channel while your call stayed up. Hearing
                and speaking in that second call is not built yet. The controls below act on your main call.
            </Banner>
        );
    }

    if (lastProbe?.outcome === "single" && lastProbe.origin.guildId === null) {
        return (
            <Banner variant="info" title="Two server calls are still untested">
                The last test started from a private call, and Discord dropped that call when a server channel was requested.
                Run the test again from a server voice channel to check whether two servers can stay connected.
            </Banner>
        );
    }

    if (lastProbe?.outcome === "single") {
        return (
            <Banner variant={OUTCOME_VARIANT.single} title="One call per Discord session">
                Discord moved this client out of its call when a second one was requested. To be in two calls, join the second
                from another session of this account: your phone, Discord PTB or Canary, or a browser. Those calls are listed
                under “Your other voice sessions”.
            </Banner>
        );
    }

    return (
        <Banner variant="warning" title="Two calls on this client are unproven">
            Run the second-connection test below to see what Discord allows. Calls your account holds on other devices are
            listed under “Your other voice sessions”. The controls use Discord's own actions. The test sends one voice
            request over this client's own connection.
        </Banner>
    );
}

function ActiveCallCard({ snapshot }: { snapshot: HubSnapshot; }) {
    const { savedCalls } = settings.use(["savedCalls"]);
    const { active } = snapshot;

    if (!active) {
        return (
            <Card>
                <Paragraph>Not in a voice call.</Paragraph>
            </Card>
        );
    }

    const saved = isSaved(savedCalls, active.channelId);
    const shown = active.participants.slice(0, 12).map(p => p.name + (p.muted ? " (muted)" : ""));
    const extra = active.participants.length - shown.length;

    return (
        <Card>
            <Flex flexDirection="column" gap="0.5em">
                <Heading>{channelLabel(active)}</Heading>
                <Paragraph style={{ color: PHASE_COLOR[active.phase] }}>
                    {phaseLabel(active.phase)} · {active.rtcState} · quality {active.quality}
                    {active.avgPing !== null ? ` · ${active.avgPing} ms` : ""}
                </Paragraph>
                <Paragraph>
                    Your mic: {active.selfMute ? "muted" : "live"} · Your audio: {active.selfDeaf ? "deafened" : "on"}
                </Paragraph>
                <Paragraph>
                    {active.participants.length} in channel: {shown.join(", ") || "none"}
                    {extra > 0 ? ` +${extra} more` : ""}
                </Paragraph>
                <Flex flexWrap="wrap" gap="0.5em">
                    {canToggleAudio() && (
                        <>
                            <Button size="small" variant="secondary" onClick={() => toggleMute()}>
                                {active.selfMute ? "Unmute" : "Mute"}
                            </Button>
                            <Button size="small" variant="secondary" onClick={() => toggleDeafen()}>
                                {active.selfDeaf ? "Undeafen" : "Deafen"}
                            </Button>
                        </>
                    )}
                    <Button size="small" variant="secondary" onClick={() => {
                        settings.store.savedCalls = toggleSaved(savedCalls, {
                            channelId: active.channelId,
                            label: channelLabel(active)
                        });
                    }}>
                        {saved ? "Remove from saved" : "Save this call"}
                    </Button>
                    <Button size="small" variant="dangerPrimary" onClick={() => leaveCall()}>
                        Leave
                    </Button>
                </Flex>
            </Flex>
        </Card>
    );
}

function RejoinCard({ snapshot }: { snapshot: HubSnapshot; }) {
    const { rejoin } = snapshot;
    if (!rejoin) return null;

    return (
        <Card variant="danger">
            <Flex alignItems="center" justifyContent="space-between">
                <Paragraph>Disconnected from {channelLabel(rejoin)}.</Paragraph>
                <Button size="small" onClick={() => joinCall(rejoin.channelId)}>Rejoin</Button>
            </Flex>
        </Card>
    );
}

function ChannelList({ title, rows, empty, secondary }: {
    title: string;
    rows: ChannelRow[];
    empty: string;
    secondary: { label: (row: ChannelRow) => string; onClick: (row: ChannelRow) => void; };
}) {
    return (
        <Flex flexDirection="column" gap="0.5em">
            <Heading>{title}</Heading>
            {rows.length === 0 && <Paragraph>{empty}</Paragraph>}
            {rows.map(row => (
                <Card key={row.channelId}>
                    <Flex alignItems="center" justifyContent="space-between">
                        <Paragraph>{channelLabel(row)} · {row.count} in voice</Paragraph>
                        <Flex gap="0.5em">
                            <Button size="small" onClick={() => joinCall(row.channelId)}>Join</Button>
                            <Button size="small" variant="secondary" onClick={() => secondary.onClick(row)}>
                                {secondary.label(row)}
                            </Button>
                        </Flex>
                    </Flex>
                </Card>
            ))}
        </Flex>
    );
}

function useRows(channelIds: string[]): ChannelRow[] {
    return useStateFromStores(
        getChannelRowStores(),
        () => describeChannels(channelIds),
        [channelIds.join(",")],
        (a, b) => JSON.stringify(a) === JSON.stringify(b)
    );
}

function Lists() {
    const { savedCalls, recentCalls } = settings.use(["savedCalls", "recentCalls"]);
    const savedRows = useRows(savedCalls.map(c => c.channelId));
    const recentRows = useRows(recentCalls.map(c => c.channelId));

    return (
        <>
            <ChannelList
                title="Saved calls"
                rows={savedRows}
                empty="Nothing saved yet. Use “Save this call” while connected."
                secondary={{
                    label: () => "Remove",
                    onClick: row => {
                        settings.store.savedCalls = toggleSaved(savedCalls, { channelId: row.channelId, label: channelLabel(row) });
                    }
                }}
            />
            <ChannelList
                title="Recent calls"
                rows={recentRows}
                empty="Channels you join will appear here."
                secondary={{
                    label: row => isSaved(savedCalls, row.channelId) ? "Unsave" : "Save",
                    onClick: row => {
                        settings.store.savedCalls = toggleSaved(savedCalls, {
                            channelId: row.channelId,
                            label: channelLabel(row)
                        });
                    }
                }}
            />
        </>
    );
}

function Diagnostics({ snapshot }: { snapshot: HubSnapshot; }) {
    const [, bump] = useState(0);
    const assessment = assessConcurrency(snapshot);

    const summary = assessment.level === "multiple"
        ? `Multiple voice connections observed in this client (voice states: ${assessment.voiceStatesThisClient}, engine: ${assessment.engineVoiceConnections ?? "n/a"}). Capture a snapshot and report it (TESTING.md).`
        : assessment.level === "single"
            ? "One voice connection observed."
            : "No voice connection observed.";

    return (
        <Card>
            <Flex flexDirection="column" gap="0.5em">
                <Heading>Feasibility probe (read-only)</Heading>
                <Paragraph>{summary}</Paragraph>
                <Paragraph>
                    Snapshots contain channel and server IDs, connection states and mute flags. They never contain tokens or
                    session IDs. {probeLog.length} captured.
                </Paragraph>
                <Flex flexWrap="wrap" gap="0.5em">
                    <Button size="small" variant="secondary" onClick={() => {
                        probeLog = appendProbe(
                            probeLog,
                            makeProbeEntry(buildSnapshot(), `snapshot #${probeLog.length + 1}`, new Date().toISOString())
                        );
                        bump(n => n + 1);
                    }}>
                        Capture snapshot
                    </Button>
                    <Button
                        size="small"
                        variant="secondary"
                        disabled={probeLog.length === 0}
                        onClick={() => copyWithToast(JSON.stringify(probeLog, null, 2), "Probe log copied")}
                    >
                        Copy log
                    </Button>
                    <Button size="small" variant="secondary" onClick={() => { clearProbeLog(); bump(n => n + 1); }}>
                        Clear
                    </Button>
                </Flex>
            </Flex>
        </Card>
    );
}

function OtherSessions() {
    const connections = useStateFromStores(getHubStores(), getAccountConnections, [], sameJson);
    const others = connections.filter(c => !c.thisClient);

    return (
        <Flex flexDirection="column" gap="0.5em">
            <Heading>Your other voice sessions ({others.length})</Heading>
            {others.length === 0 && (
                <Paragraph>
                    No other device or client of this account is in voice. Calls joined from your phone, Discord PTB or Canary,
                    or a browser appear here.
                </Paragraph>
            )}
            {others.map(c => (
                <Card key={c.guildId ?? c.channelId}>
                    <Flex alignItems="center" justifyContent="space-between">
                        <Paragraph>{channelLabel(c)} · {c.participantCount} in voice · {connectionFlags(c)}</Paragraph>
                        <Paragraph style={{ color: "var(--text-muted)" }}>Controlled on that device</Paragraph>
                    </Flex>
                </Card>
            ))}
        </Flex>
    );
}

function SecondConnectionTest({ snapshot }: { snapshot: HubSnapshot; }) {
    const { savedCalls, recentCalls, lastProbe } = settings.use(["savedCalls", "recentCalls", "lastProbe"]);
    const [running, setRunning] = useState(isProbeRunning);
    const [pending, setPending] = useState<string | null>(null);
    useEffect(() => subscribeProbeRunning(() => setRunning(isProbeRunning())), []);

    const ids = [...new Set([...savedCalls, ...recentCalls].map(c => c.channelId))].slice(0, 8);
    const candidates = useStateFromStores(
        getHubStores(),
        () => ids.map(id => ({ ...getChannelRef(id), blocker: probeBlocker(id) })),
        [ids.join(","), running],
        sameJson
    );
    const pendingRow = candidates.find(c => c.channelId === pending && !c.blocker);
    const origin = snapshot.active ? channelLabel(snapshot.active) : "your call";

    async function run(channelId: string) {
        setPending(null);
        settings.store.lastProbe = await runSecondConnectionProbe(channelId);
    }

    return (
        <Flex flexDirection="column" gap="0.5em">
            <Heading>Second-connection test</Heading>
            <Paragraph>
                Asks Discord for a voice state in a channel of another server while you stay in your call, using this client's
                own connection. It answers whether one client can hold two calls. Targets come from your saved and recent calls.
            </Paragraph>
            {running && <Paragraph style={{ color: "var(--status-warning)" }}>Test running, about 10 seconds…</Paragraph>}
            {candidates.length === 0 && <Paragraph>Join or save a voice channel in another server to use it as a target.</Paragraph>}
            {candidates.map(c => (
                <Card key={c.channelId}>
                    <Flex alignItems="center" justifyContent="space-between">
                        <Paragraph style={c.blocker ? { color: "var(--text-muted)" } : undefined}>
                            {channelLabel(c)}{c.blocker ? ` · ${c.blocker}` : ""}
                        </Paragraph>
                        <Button size="small" variant="secondary" disabled={!!c.blocker} onClick={() => setPending(c.channelId)}>
                            Test
                        </Button>
                    </Flex>
                </Card>
            ))}
            {pendingRow && (
                <Card variant="warning">
                    <Flex flexDirection="column" gap="0.5em">
                        <Paragraph>
                            For about 10 seconds MultiCall asks Discord to put you in {channelLabel(pendingRow)} while you stay in
                            {" "}{origin}. People there may see you join and leave. If Discord moves you, MultiCall rejoins {origin}.
                        </Paragraph>
                        <Flex gap="0.5em">
                            <Button size="small" onClick={() => run(pendingRow.channelId)}>Run test</Button>
                            <Button size="small" variant="secondary" onClick={() => setPending(null)}>Cancel</Button>
                        </Flex>
                    </Flex>
                </Card>
            )}
            {lastProbe && (
                <Card variant={OUTCOME_VARIANT[lastProbe.outcome]}>
                    <Flex flexDirection="column" gap="0.5em">
                        <Heading>Last result: {probeOutcomeLabel(lastProbe.outcome)}</Heading>
                        <Paragraph>{lastProbe.summary}</Paragraph>
                        <Paragraph>{lastProbe.cleanup} · {new Date(lastProbe.at).toLocaleString()}</Paragraph>
                        <Flex gap="0.5em">
                            <Button
                                size="small"
                                variant="secondary"
                                onClick={() => copyWithToast(JSON.stringify(lastProbe, null, 2), "Test report copied")}
                            >
                                Copy report
                            </Button>
                        </Flex>
                    </Flex>
                </Card>
            )}
        </Flex>
    );
}

function DashboardBody() {
    const snapshot = useStateFromStores(getHubStores(), buildSnapshot, [], (a, b) => snapshotKey(a) === snapshotKey(b));
    const { showDiagnostics } = settings.use(["showDiagnostics"]);

    return (
        <Flex flexDirection="column" gap="1em">
            <BannerCard />
            <RejoinCard snapshot={snapshot} />
            <ActiveCallCard snapshot={snapshot} />
            <OtherSessions />
            <Lists />
            <SecondConnectionTest snapshot={snapshot} />
            {showDiagnostics && <Diagnostics snapshot={snapshot} />}
            <Paragraph style={{ color: "var(--text-muted)" }}>
                Not available yet: per-call volume and mixing audio from several calls. They need two calls in this client,
                which is not built.
            </Paragraph>
        </Flex>
    );
}

export function Dashboard(props: RenderModalProps) {
    return (
        <Modal
            {...props}
            title="MultiCall"
            size="lg"
            actions={[{ text: "Close", variant: "secondary", onClick: props.onClose }]}
        >
            <DashboardBody />
        </Modal>
    );
}
