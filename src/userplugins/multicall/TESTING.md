# TESTING.md

**A green build is not working voice.** §1 proves the code compiles and the pure logic is right. Voice behaviour exists only in §2–§3, and every row there is **NOT RUN**.

## 1. Automated checks: run 2026-12-04 on this PC
| Check | Command | Result |
|---|---|---|
| Locked deps | `pnpm install --frozen-lockfile` | PASS, lockfile up to date |
| Typecheck, whole repo | `pnpm test:ts` | PASS, exit 0 (one narrowing error found and fixed) |
| Lint, whole repo incl. plugin | `pnpm lint` | PASS, exit 0. Negative control: a planted file in the plugin folder failed it (exit 1) and was removed |
| Unit tests | `pnpm exec tsx --test src/userplugins/multicall/state.test.ts` | PASS 16/16 |
| Dev build | `pnpm build --dev` | PASS. `name:"MultiCall"` ×1 and probe code present in `dist/renderer.js`; test file not bundled |
| Full repo suite | `pnpm test` (typecheck, standalone + web builds, lint, fmt:check, plugin JSON) | PASS, exit 0. Dev build restored afterwards |
| Independent UI check | `ui-consistency:verifying` by a separate agent, calibrated with one planted defect (found) | 5/7 pass. Fixed: banner structure, misleading "Not run" label and "own actions only" copy, stuck "Test running" after reopening, mismatched result colours |
| Independent code review | `probe.ts` and `actions.ts` by a separate agent | 6 confirmed bugs (stranding in B, unknown session treated as same, no cleanup on stop, running stuck on early throw, rejoin result ignored, user actions overridden) and 4 risks. All fixed. Fixes re-checked by typecheck, lint, tests and build, but **not re-reviewed by a second agent** |

Gotcha: oxlint follows `.gitignore`. `pnpm lint` sees the plugin only because of the `!src/userplugins/multicall/` exception.

## 2. Manual tests (live Discord), all NOT RUN
Use a test server, and an alt account where you can. Keep DevTools open (Ctrl+Shift+I) to see `[MultiCall]` errors.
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
