# DEVELOPMENT.md

## Environment (verified 2026-12-04 on this PC)
| Tool | Required | Installed |
|---|---|---|
| Node.js | `>=22` (package.json `engines`) | v24.21.0 |
| pnpm | `pnpm@12.15.0` (package.json `packageManager`) | 12.15.0 |
| Git | any recent | 2.56.1 |
| VS Code | any | 1.144.0 |
| TypeScript | `^6.0.3` repo devDependency. Use `pnpm exec tsc`; a global install is not needed | 6.0.3 |
| GitHub CLI | optional, for PRs on your fork | not installed |

### Windows setup from scratch (PowerShell)
```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install Microsoft.VisualStudioCode
corepack enable
corepack prepare pnpm@12.15.0 --activate
winget install GitHub.cli   # optional
```
Verify:
```powershell
node --version; pnpm --version; git --version; code --version
```
Get the code and build:
```powershell
git clone https://github.com/JimmyNuetronTzch/Vencord.git C:\Users\Walter\Documents\MultiCall-Dev\Vencord
cd C:\Users\Walter\Documents\MultiCall-Dev\Vencord
git switch multicall/dev
pnpm install --frozen-lockfile
pnpm build --dev
pnpm inject   # once per Discord install; this PC is already injected
```

## Repository
- Fork `origin` = `JimmyNuetronTzch/Vencord`; `upstream` = `Vendicated/Vencord` (read-only for us).
- Branch `multicall/dev`, based on upstream `ce9355e9`. The plugin was untracked until the `.gitignore` exception added on 2026-12-04.
- Backup of the pre-2026-12-04 plugin: `C:\Users\Walter\Documents\MultiCall-Dev\backups\multicall-20261204-*`.

## Dev loop
1. Edit `src/userplugins/multicall/*`
2. `pnpm test:ts`, then lint and unit tests (commands in `/CLAUDE.md`)
3. `pnpm build --dev`
4. Ctrl+R in Discord, then check the console for `[MultiCall]` errors

## Progress log
- **2026-11-22 to 24** (claude.ai, Linux sandbox): first docs; Call Hub fallback (active call, saved/recent, join/leave/rejoin, read-only probe); 8 unit tests; builds verified in the sandbox; mute/deafen removed as unverified.
- **2026-12-04** (Claude Code on this PC): audited existing work and backed it up; found Discord already loads this repo's `dist`. Researched feasibility (docs, Vencord types, community threads); inspecting the login-page bundle failed because voice code is lazy-loaded after login. Added the account-wide connection list, Mute/Deafen resolved at runtime, the second-connection test (`probe.ts`) with interceptor isolation, outcome-aware banner, `lastProbe` setting and 8 new unit tests. Rewrote all docs. Independent UI check and code review run; all their findings fixed. Full `pnpm test` is green (see TESTING.md). `.gitignore` now tracks `src/userplugins/multicall/`. Committed locally on `multicall/dev` as `9605f866` with author `JimmyNuetronTzch <JimmyNuetronTzch@users.noreply.github.com>` (repo-only git config). Pushed to `origin/multicall/dev`.
- **2026-12-04, first live run:** the dashboard crashed on open because the store arrays were captured at module load (TESTING.md §4). Fixed with lazy getters in `observer.ts` and rebuilt.
- **2026-12-05:** dashboard renders. First T2 ran from a private call: `single`, and cleanup worked. It verified 5 internals ([R] in ARCHITECTURE.md §8). The test now refuses private-call origins, which answer a different question and can ring members on rejoin. Banner explains a private-call result.
- **2026-12-05, live test run** (Claude driving the owner's Discord with permission, mic muted): M1–M6 pass, M8 partial; DevTools is blocked in Discord stable, so the console was not read. T2 server → server: `single`, so P1-B is off and T1 decides the rest. Found that MultiCall broke **all** Vencord settings saves after the second recent or saved call: list helpers stored settings proxies, which Electron's IPC can't clone. Reproduced with the real `SettingsStore` under Node, wrote two failing tests, fixed `addRecent`/`toggleSaved` to return plain copies and routed Remove through `toggleSaved`. Typecheck, lint, 18/18 tests and dev build pass. Verified live after reload: saves reach `settings.json` immediately.
