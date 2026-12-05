# CLAUDE.md — MultiCall (fork of Vencord)

@AGENTS.md

## Project
- MultiCall is a Vencord **userplugin** in `src/userplugins/multicall/`. All project docs live there.
- Fork `JimmyNuetronTzch/Vencord`, branch `multicall/dev`. `upstream` = `Vendicated/Vencord`: never push to it, never open issues or PRs there (AGENTS.md).
- Discord desktop on this PC loads `dist/patcher.js` from this repo (`%LOCALAPPDATA%\Discord\app-*\resources\app.asar` shim). Rebuild, then Ctrl+R in Discord.

## Read before working (do not re-research what they settle)
1. `src/userplugins/multicall/TODO.md`: next tasks, in order
2. `src/userplugins/multicall/ARCHITECTURE.md`: verified facts, evidence levels, feasibility
3. `src/userplugins/multicall/DEVELOPMENT.md`: environment, progress log

## Commands (PowerShell, repo root)
- Typecheck: `pnpm test:ts`
- Lint: `pnpm lint`. It covers the plugin only because `.gitignore` has `!src/userplugins/multicall/`. Without that line, pass the files to oxlint explicitly.
- Unit tests: `pnpm exec tsx --test src/userplugins/multicall/state.test.ts`
- Build: `pnpm build --dev` (always `--dev`, per AGENTS.md)

## Rules
- Never read tokens, session ids or auth stores. Never open extra Gateway or voice sessions. No self-bots, no token reuse, no DAVE bypass.
- Resolve Discord internals that no upstream plugin uses with non-throwing `find(filters...)` at runtime. Hide the feature when the lookup misses.
- Keep `state.ts` free of Discord imports so `node:test` can run it.
- Never read `@webpack/common` stores at module top level (e.g. `const list = [VoiceStateStore]`). They are `let` bindings assigned after plugins load, so read them inside functions. Typecheck, lint and the build cannot catch this.
- Never put values read from `settings.store` or `settings.use` back into settings inside a new array or object (`[...list, x]`, `list.filter(...)`). The entries are proxies that Electron's IPC can't clone, so every later Vencord settings save fails silently, for all plugins. Store plain copies (`state.ts` helpers do). Check by reading `plugins.MultiCall` in `%APPDATA%\Vencord\settings\settings.json`.
- Mark every claim in ARCHITECTURE.md as [S] source, [R] runtime-observed, [D] Discord docs or [U] unverified.
- Make targeted edits. After each work session, update TODO.md and the DEVELOPMENT.md log.
