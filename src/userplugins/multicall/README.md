# MultiCall

A Vencord plugin for managing every voice connection of your Discord account from one dashboard. It also includes a built-in test that finds out whether Discord lets one client hold a second call.

**Status (2026-12-04):** builds, typechecks, lints and passes 16 unit tests. **No voice behaviour has been tested in a live client yet.** Two simultaneous calls in one client are **not implemented** and **not proven possible**. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Features
| Feature | State |
|---|---|
| Dashboard (Toolbox → **Open MultiCall**) | Built |
| This client's call: server › channel, RTC state, quality, ping, participants | Built |
| Controls: Mute, Deafen, Leave, Save | Built. Mute/Deafen appear only if Discord's action module is found at runtime |
| **Your other voice sessions**: calls your account holds on your phone, Discord PTB/Canary or a browser | Built (read-only) |
| Saved and recent calls with Join, Rejoin after a disconnect | Built |
| **Second-connection test**: asks Discord for a voice state in a second server on this client, records the reply, then restores your call | Built (experimental, user-triggered) |
| Read-only snapshot probe of voice states and engine connections | Built |
| Second call with audio in the same client | Not built. Depends on the test result |
| Controlling another session's call from this dashboard | Not built. Planned local bridge (TODO.md) |
| Per-call volume, mixing several calls | Not built. Needs two connections in one client |

## Install (Windows, this PC)
```powershell
cd C:\Users\Walter\Documents\MultiCall-Dev\Vencord
pnpm install --frozen-lockfile
pnpm build --dev
```
Discord desktop already loads this repo's `dist`. Press **Ctrl+R** in Discord, or restart it, then enable **MultiCall** in Settings → Vencord → Plugins. On another PC, run `pnpm inject` once.

## Safety
MultiCall uses only your logged-in client's own Discord actions and Gateway connection. It never reads tokens or session ids and never opens extra logins. Test reports contain channel and server ids, connection states and mute flags only.

Vencord itself is a client modification, which Discord's Terms of Service do not allow. That risk exists with or without this plugin. Use a test server, and an alt account where you can.

## Docs
[ARCHITECTURE.md](ARCHITECTURE.md) (feasibility and design) · [TESTING.md](TESTING.md) · [TODO.md](TODO.md) · [DEVELOPMENT.md](DEVELOPMENT.md) · instructions for Claude: `/CLAUDE.md`
