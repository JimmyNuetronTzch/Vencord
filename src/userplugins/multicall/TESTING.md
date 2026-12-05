# TESTING.md

**A green build is not working voice.** §1 proves the code compiles and the pure logic is right. Voice behaviour is known only from the live runs in §4.

## 1. Automated checks: run 2026-12-04 on this PC
| Check | Command | Result |
|---|---|---|
| Locked deps | `pnpm install --frozen-lockfile` | PASS, lockfile up to date |
| Typecheck, whole repo | `pnpm test:ts` | PASS, exit 0 (one narrowing error found and fixed) |
| Lint, whole repo incl. plugin | `pnpm lint` | PASS, exit 0. Negative control: a planted file in the plugin folder failed it (exit 1) and was removed |
| Unit tests | `pnpm exec tsx --test src/userplugins/multicall/state.test.ts` | PASS 18/18 (2026-12-05: two added for the settings-save bug in §4; both failed with `DataCloneError` before the fix) |
| Dev build | `pnpm build --dev` | PASS. `name:"MultiCall"` ×1 and probe code present in `dist/renderer.js`; test file not bundled |
| Full repo suite | `pnpm test` (typecheck, standalone + web builds, lint, fmt:check, plugin JSON) | PASS, exit 0. Dev build restored afterwards |
| Independent UI check | `ui-consistency:verifying` by a separate agent, calibrated with one planted defect (found) | 5/7 pass. Fixed: banner structure, misleading "Not run" label and "own actions only" copy, stuck "Test running" after reopening, mismatched result colours |
| Independent code review | `probe.ts` and `actions.ts` by a separate agent | 6 confirmed bugs (stranding in B, unknown session treated as same, no cleanup on stop, running stuck on early throw, rejoin result ignored, user actions overridden) and 4 risks. All fixed. Fixes re-checked by typecheck, lint, tests and build, but **not re-reviewed by a second agent** |

Gotcha: oxlint follows `.gitignore`. `pnpm lint` sees the plugin only because of the `!src/userplugins/multicall/` exception.

## 2. Manual tests (live Discord)
Use a test server, and an alt account where you can. Results are in §4.
- Discord stable blocks DevTools (Ctrl+Shift+I does nothing), so `[MultiCall]` console errors can't be read there. Enabling DevTools is a Discord setting only the owner should change.
- While any modal is open, the title-bar toolbox can't be clicked. M8 as written ("modal open") therefore needs DevTools: `Vencord.Plugins.stopPlugin(Vencord.Plugins.plugins.MultiCall)`.
- To check that settings persist, read `%APPDATA%\Vencord\settings\settings.json` (only the `plugins.MultiCall` key) and its modified time.
| ID | Steps | Expected |
|---|---|---|
| M1 | Ctrl+R in Discord, enable MultiCall | No console errors |
| M2 | Toolbox → Open MultiCall | Modal with banner, "Not in a voice call" |
| M3 | Join a voice channel normally | Card shows server › channel, RTC state, ping, participants |
| M4 | Press Mute, then Deafen (if shown) | Discord's own mute/deafen toggle and the card updates. If the buttons are missing, the action module was not found: note it |
| M5 | Save, restart Discord, Join from Saved | Joins. Recent list fills newest-first |
| M6 | Leave | Disconnects (`selectVoiceChannel(null)`) |
| M7 | Get disconnected (drop network) | Rejoin card appears and works |
| M8 | Disable the plugin while the modal is open | Modal closes, no errors |

## 3. Feasibility tests
**T1: two sessions (no plugin code involved).** Desktop in channel A of server 1. Phone (same account) joins channel B of server 2. Wait 30 s.
- Record whether the desktop stays in A, and whether the dashboard's "Your other voice sessions" lists B.

**T2: second connection on this client.** Join channel A, a **server** voice channel (the test refuses private calls). Save or join (then return to A) a channel B in another server. Open MultiCall → Second-connection test → **Test** on B → **Run test**. Wait about 10 s, then press **Copy report** and paste it below.
- `multi`: Gateway allowed it → TODO P1-B. `single`: one per session → TODO P1-A if T1 passed. `inconclusive` or `no-response`: run it twice more.
- After any outcome you must be back in A. If not, that is a bug: record it.

## 4. Results
| Date | Test | Result | Notes |
|---|---|---|---|
| 2026-12-04 | M2 open dashboard | **FAIL → fixed, retest pending** | "useStateFromStores tried to load a non-existent store. Loaded 0 stores". `observer.ts` built its store arrays at module load, before Vencord's `@webpack/common` stores were assigned. Now built on first use. Bug dated from the first session; static checks cannot catch it |
| 2026-12-05 | M2 open dashboard (after fix) | PASS | Dashboard rendered; the test ran from it |
| 2026-12-05 | T2 from a **private call** → server channel (MaxHub › real) | `single` | Private-call state removed at 231 ms, server state granted at 253 ms, voice server at 418 ms, origin RTC `DISCONNECTED` at 8 s. Cleanup left MaxHub (removal seen at 8136 ms) and rejoined the call. Server→server not tested yet; the test now requires a server-channel origin |
| 2026-12-05 | M1 reload, plugin loads | PASS, partial | Loaded after Ctrl+R with no crash or error toast. Console not read: Discord stable blocks DevTools (§2) |
| 2026-12-05 | M2 open dashboard | PASS | Banner, call card, lists and test card render |
| 2026-12-05 | M3 call card | PASS | Group call: name, `RTC_CONNECTED`, 3 participants with mute marks. Server channel: "quality fine · 5–10 ms". The group call showed "quality unknown · 0 ms" in both views, cause unknown (TODO P2) |
| 2026-12-05 | M4 Mute / Deafen | PASS | Buttons shown, so the action module was found at runtime. Discord's own mute and deafen toggle, and the card follows. Undeafen restores the earlier mute |
| 2026-12-05 | M5 save, restart, join from saved | PASS after fix | Save, Remove and Join from Saved work. The restart step exposed the settings bug below. After the fix, each save reached `settings.json` at once |
| 2026-12-05 | M6 Leave | PASS | `selectVoiceChannel(null)` disconnects. Card shows "Not in a voice call", no Rejoin card |
| 2026-12-05 | M8 disable plugin | PASS, partial | Off and on from the Plugins page: "Open MultiCall" leaves the toolbox and returns, and `enabled` persists. The modal-open variant was not run (§2) |
| 2026-12-05 | **Bug: Vencord settings stop saving** | **FAIL → fixed, verified live** | `addRecent`, `toggleSaved` and the Remove button built new arrays from `settings.store` values. Those entries are Vencord settings proxies, and Electron's IPC can't clone a proxy. From the second recent or saved call on, every Vencord settings save failed for the rest of the session, for **all plugins**. The save listener throws before React's listeners run, so the UI went stale too (late "Saved" update, a plugin switch that seemed not to move). `settings.json` was last written at 20:43, which is why the first T2 result and the recent calls vanished on reload. Fix: the helpers return plain copies. Reproduced first with Vencord's real `SettingsStore` under Node. Live after reload: two saved entries reached `settings.json` at 21:09:47, removals at 21:09:59 |
| 2026-12-05 | T2 **server → server** (Specialized assistance › vc → MaxHub › real) | `single` | Origin state removed at 103 ms, target granted at 110 ms, voice server at 240 ms, origin RTC `DISCONNECTED` at 8 s, target left at 8135 ms. Cleanup rejoined vc. Banner switched to "One call per Discord session". Report below |

### T2 report, server → server (2026-12-05)
```json
{
  "at": "2026-12-05T03:01:11.074Z",
  "origin": { "guildId": "1297781421842239570", "channelId": "1524285703117340742", "label": "Specialized assistance › vc" },
  "target": { "guildId": "1005866214821732472", "channelId": "1253896032991973467", "label": "MaxHub › real" },
  "outcome": "single",
  "summary": "Discord moved this session out of Specialized assistance › vc when MaxHub › real was requested. One session holds one voice connection.",
  "cleanup": "Left MaxHub › real. Rejoined Specialized assistance › vc.",
  "observations": [
    { "t": 103, "kind": "state", "guildId": "1297781421842239570", "channelId": null, "sameSession": true },
    { "t": 110, "kind": "state", "guildId": "1005866214821732472", "channelId": "1253896032991973467", "sameSession": true },
    { "t": 240, "kind": "server", "guildId": "1005866214821732472", "channelId": null, "sameSession": true, "detail": "endpoint" },
    { "t": 8011, "kind": "origin-check", "guildId": "1297781421842239570", "channelId": "1524285703117340742", "sameSession": true, "detail": "DISCONNECTED" },
    { "t": 8135, "kind": "state", "guildId": "1005866214821732472", "channelId": null, "sameSession": true }
  ]
}
```
