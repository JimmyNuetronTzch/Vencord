# TODO.md (priority order)

## P0: unblockers
- [ ] **T1:** one account in voice on two sessions at once (phone + desktop). Record the result in TESTING.md. **This now decides everything:** T2 ruled out a second call on one client, so P1-A is the only path to two calls.
- [x] Live load check: M1–M6 pass, M8 partial (2026-12-05, TESTING.md §4).
- [x] T2 from a private call: `single` (2026-12-05).
- [x] T2 from a server voice channel: `single` (2026-12-05). P1-B is off.
- [x] Fixed: list writes stored settings proxies, which stopped all Vencord settings saves (2026-12-05). Regression tests added.
- [x] Commit the plugin and docs on `multicall/dev` (`9605f866`) and push to the fork.
- [ ] Read the console for `[MultiCall]` errors (M1) and run M8 with the dashboard open. Both need DevTools, which Discord stable blocks. Enabling it is the owner's call.
- [ ] Verify the remaining [U] internal in ARCHITECTURE.md §8 (`"@me"` key for DM voice states).

## P1: build the path the tests choose (ARCHITECTURE.md §7)
- [ ] **P1-A (if T1 passes): multi-session bridge.** `native.ts` named pipe `\\.\pipe\vencord-multicall` between Discord Stable/PTB/Canary instances. The first instance serves; others connect. Messages: `state` (connections) and allow-listed `command`s (join/leave/mute/deafen). Shared secret in the Vencord data dir. Dashboard rows for other sessions get controls.
- [ ] ~~P1-B: secondary RTC connection in-client.~~ Ruled out: the Gateway moves the session instead of adding a second voice state (T2, both origins).

## P2
- [ ] Group call card shows "quality unknown · 0 ms" while server channels show a ping. Find where `avgPing` and `quality` come from for private calls; hide them when unknown.
- [ ] Per-call audio. Desktop native engine: per-user volume via `setLocalVolume` for each call's participants (only meaningful with P1-A).
- [ ] Context menu on voice channels: "Save to MultiCall" / "Test as second call".
- [ ] Error surface: show the last action failure in the dashboard, not only a toast.

## P3
- [ ] `winget install GitHub.cli` to manage the fork from the terminal.
- [ ] Decide whether to move the plugin into its own repo (common for userplugins) or keep it on the fork branch.
