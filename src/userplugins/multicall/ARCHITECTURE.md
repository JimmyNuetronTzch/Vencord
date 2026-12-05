# ARCHITECTURE.md

Baseline: Vencord `ce9355e9` (v1.15.18), Discord desktop `app-1.0.9271`. Updated 2026-12-04.
Evidence: **[S]** read in source or type stubs · **[D]** Discord developer docs · **[R]** observed in a live client · **[U]** unverified.
[R] items come from the live runs on 2026-12-05 (TESTING.md §4).

## 1. Feasibility verdict
**Can one account hold several independent voice connections at once?**
- **In one client session, private call + server channel:** not possible [R]. 231 ms after op 4 for a server channel, the Gateway removed this session's private-call voice state. The grant for the server channel came 22 ms later, so the server moved the session: the client did not drop the call itself.
- **In one client session, two server channels:** not possible [R]. 103 ms after op 4 for MaxHub, the Gateway set this session's state in the origin server to no channel. The grant in MaxHub came 7 ms later, and the origin's media connection was `DISCONNECTED` at 8 s. Bots can hold one voice state per guild [D], but this user session could not.
- **Across several sessions** (phone + desktop, or Stable + PTB/Canary, each logged in normally): unknown. Community reports contradict each other and there is no official statement (§6). Manual test **T1** settles it in about a minute.
- **Re-implementing the voice stack with the account token is ruled out.** It is a self-bot pattern and needs DAVE end-to-end encryption.

## 2. Discord voice pipeline [D]
1. The client sends Gateway **op 4** `{guild_id, channel_id, self_mute, self_deaf}`.
2. The Gateway replies with **VOICE_STATE_UPDATE** (carries `session_id`) and **VOICE_SERVER_UPDATE** (`token`, `guild_id`, `endpoint`).
3. The client connects a voice WebSocket to `endpoint` with server id, user id, session id and the voice token, then UDP/RTP with DAVE E2EE.
The docs address voice state per guild and state no per-account limit. They say nothing about user accounts specifically.

## 3. Client model [S]
| Piece | Fact | Meaning |
|---|---|---|
| `RTCConnectionStore` | `getRTCConnection()`, `getState()`, `getChannelId()`, with no channel argument | One active voice connection per client |
| `SelectedChannelStore.getVoiceChannelId()` | Returns one id | UI is single-call |
| `VoiceStateStore` | `Record<guildId, Record<userId, VoiceState>>`; `getVoiceStateForSession(userId, sessionId)`; `getCurrentClientVoiceChannelId(guildId)` | Can represent one account in several guilds' voice at once (from different sessions); one state per (guild, user) |
| `MediaEngine` | `connections: Set`, contexts `default`/`stream`; `connect(userId, channelId, opts)` returns a media connection | Engine holds several connections (voice + Go Live). It does media only: the voice WebSocket handshake is in Discord's JS RTC class |
| `FluxDispatcher` | `addInterceptor(fn)`, `_interceptors` | An interceptor returning true cancels a dispatch [S: type stub]. Runtime shape is [U] |
| Volume, pan | Keyed per user and context, not per call | No native per-call volume |

## 4. Feasibility tiers
| Tier | Approach | Status |
|---|---|---|
| Supported | Dashboard over this client's connection; Discord's own join/leave/mute actions | **Built** |
| Supported | Reading the account's voice states from other sessions (`VoiceStateStore`) | **Built** (read-only) |
| Supported if T1 passes | Several official clients of one account (phone, PTB/Canary, browser), each holding one call, each logged in by the user | Works with no code. Controlling them from one dashboard needs a local bridge (TODO P1-A) |
| Ruled out [R] | Second voice state on this client's own Gateway session (op 4 for a second guild) | The Gateway moves the session instead (T2 `single` from a private call and from a server channel). The test stays in the dashboard |
| Ruled out | Second RTC connection inside the client: route intercepted `VOICE_SERVER_UPDATE` for guild B to a second instance of Discord's RTC class | Needs the second voice state above, which the Gateway refuses. Not built (was TODO P1-B) |
| Prohibited | Token extraction or reuse, extra Gateway logins, self-bots, headless clients, spoofed sessions, fake mute/deafen, DAVE bypass | Never |

## 5. Plugin design
```
index.tsx      plugin definition, toolbox action, recent-call listener, cleanup on stop
settings.ts    persisted: savedCalls, recentCalls, lastProbe, maxRecentCalls, showDiagnostics
state.ts       pure types and logic (no Discord imports): phases, lists, evaluateProbe, connection sorting
observer.ts    store reads: active call, participants, account connections, snapshot
actions.ts     Discord actions: selectVoiceChannel; toggleSelfMute/Deaf resolved at runtime
probe.ts       second-connection test (T2)
Dashboard.tsx  modal UI
```
**Settings writes:** values read from `settings.store` or `settings.use` are Vencord proxies, also inside arrays. Electron's IPC can't clone a proxy, so storing one makes every later Vencord settings save fail for the session [R]. List writes therefore go through `state.ts` helpers (`addRecent`, `toggleSaved`) that return plain copies.
**Second-connection test (`probe.ts`)**, user-triggered from the dashboard:
1. Preconditions: this client is RTC_CONNECTED in channel A. Target B is a voice channel in another server and the user has CONNECT there. This client's voice session is identifiable (compared for equality only, never stored). The socket method takes one options object. The interceptor really is installed and removable. If any check fails, nothing is sent.
2. Installs a dispatcher interceptor. For 8 s it hides from Discord's stores only (a) this user's voice states in guild B that belong to this client's voice session and (b) `VOICE_SERVER_UPDATE` for guild B. Everything else passes untouched. Each hidden event is recorded without its token or session id.
3. Sends op 4 for B through the client's own `GatewayConnectionStore.getSocket().voiceStateUpdate` [U].
4. `evaluateProbe` decides: `multi` (B granted, voice server sent, A still connected), `single` (A removed, or A's media dropped), `inconclusive`, or `no-response`.
5. Cleanup: **always** sends the leave for B, waits 2.5 s, then restores A. If the client dropped A it rejoins; if A is still selected after a `single`/`inconclusive` result it re-sends A's voice state; if the user moved elsewhere it leaves them there. The interceptor is always removed. If the user changes channels in B's server during the test, MultiCall stops hiding events and aborts. Plugin `stop()` mid-test leaves B, rejoins A if the client has no call, and removes the interceptor.
**Limits:** `multi` proves the Gateway grants the state. It does not prove a voice server accepts a second media session or that audio flows. That is P1-B.

## 6. External evidence (2026-12-04 search)
- Discord docs: per-guild voice state, no stated per-account limit [D].
- Support-community threads (user posts, no staff statement) disagree. Some say a second device or a second voice channel replaces the first. One 2024-era thread (now removed) asked for a setting to leave voice on one device when joining from another, which implies multi-device voice was possible then. Treat all of these as [U].

## 7. Decision tree after testing
- ~~**T2 = multi** → build P1-B (second RTC connection in-client).~~ T2 was `single` from both origins (2026-12-05), so P1-B is off.
- **T1 passes** → build P1-A (multi-session bridge). Each call is a real, separate official session.
- **T1 fails** → one call per account. MultiCall stays a hub with fast switching. Say so plainly.

## 8. Discord internals used
Verified [R] in the 2026-12-05 runs:
- `GatewayConnectionStore.getSocket().voiceStateUpdate({guildId, channelId, selfMute, selfDeaf, selfVideo})`: the server answered with the requested channel
- `FluxDispatcher.addInterceptor` and an array `_interceptors`: installed, verified and removed
- The `VOICE_SERVER_UPDATE` action carries `guildId` and `endpoint`
- Voice-state actions carry `sessionId`; a private call's state has `guildId: null`
- `selectVoiceChannel(channelId)` rejoins, and joins from the Saved list
- `selectVoiceChannel(null)` leaves
- `find(filters.byProps("toggleSelfMute", "toggleSelfDeaf"))` finds the audio actions; both toggle Discord's own mute and deafen state
- The test is refused with "Same server as your call", "Not a server voice channel" and "Join a voice channel first" where expected

Still unverified [U]: DM voice states are keyed `"@me"` in `getAllVoiceStates()`. Why a group call reports "quality unknown · 0 ms" while a server channel reports a ping.
