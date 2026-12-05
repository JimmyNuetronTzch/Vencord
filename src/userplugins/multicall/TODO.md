# TODO.md (priority order)

## P0: unblockers
- [ ] **Live load check:** reload Discord, enable MultiCall, run M1–M6 (TESTING.md). Record console errors.
- [ ] **T1:** one account in voice on two sessions at once (phone + desktop). Record the result in TESTING.md.
- [x] T2 from a private call: `single` (2026-12-05).
- [ ] **T2 from a server voice channel** to a channel in another server. Paste "Copy report" into TESTING.md. This decides P1-A vs P1-B.
- [x] Commit the plugin and docs on `multicall/dev` (`9605f866`).
- [ ] Push `multicall/dev` to the fork (needs owner approval).
- [ ] Verify the [U] internals in ARCHITECTURE.md §8 from the DevTools console. Update evidence levels to [R].

## P1: build the path the tests choose (ARCHITECTURE.md §7)
- [ ] **P1-A (T2 single, T1 passes): multi-session bridge.** `native.ts` named pipe `\\.\pipe\vencord-multicall` between Discord Stable/PTB/Canary instances. The first instance serves; others connect. Messages: `state` (connections) and allow-listed `command`s (join/leave/mute/deafen). Shared secret in the Vencord data dir. Dashboard rows for other sessions get controls.
- [ ] **P1-B (T2 multi): secondary RTC connection.** Find Discord's RTC connection class with `wpsearch` in a live client. Create a second instance from the intercepted `VOICE_STATE_UPDATE` (session) and `VOICE_SERVER_UPDATE` (endpoint, token kept in memory only). Keep it hidden from `RTCConnectionStore`. Lifecycle: connect, reconnect, leave, cleanup on stop.

## P2
- [ ] Per-call audio. Desktop native engine: per-user volume via `setLocalVolume` for each call's participants. Web/Vesktop: Web Audio gain per connection (only after P1-B).
- [ ] Context menu on voice channels: "Save to MultiCall" / "Test as second call".
- [ ] Error surface: show the last action failure in the dashboard, not only a toast.

## P3
- [ ] `winget install GitHub.cli` to manage the fork from the terminal.
- [ ] Decide whether to move the plugin into its own repo (common for userplugins) or keep it on the fork branch.
