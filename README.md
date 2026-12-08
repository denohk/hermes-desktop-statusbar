# Hermes Desktop Status Bar

**English** · [繁體中文說明書](README.zh-HK.md)

**The Hermes CLI status bar — finally inside the desktop app. Plus one-click New / Stop / Sessions.**

[![MIT](https://img.shields.io/badge/license-MIT-4c8cff)](LICENSE)
![single file](https://img.shields.io/badge/plugin-single--file-3ddc97)
![no telemetry](https://img.shields.io/badge/telemetry-none-888)

![Hermes desktop status bar with the model, context meter, cache hit rate, tokens per second and New / Stop / Sessions buttons](assets/statusbar.png)

A single-file plugin for the [Hermes Agent](https://hermes-agent.nousresearch.com/docs) desktop app that puts
live model, **context usage %**, cache hit rate, tokens/sec and token counts in the status bar — adds the
three buttons you reach for all day, and tells you **which session is actually using the LLM** when several
are busy at once.

> **If this saves you a click, a ⭐ on the repo helps other Hermes users find it.**

```
deepseek-v4.1-flash │ [███░░░░░░░] 46% │ 456.6k/1.0M │ ◎ 96% │ ↑ 63 t/s │ ↑457.2k ↓8.1k   ＋  ■  ☰
```

---

## Why

The desktop app ships these readouts **hidden by default** (`context-usage`, `cache-hit-rate`, `tokens-per-second`
start out of the way), and even when you turn them on you get three separate pills with no token counts and no
"how big is my context window" number.

*(Also searched for as: Hermes desktop status bar, Hermes desktop plugin, context usage indicator,
token counter for Hermes Agent, status line for Hermes desktop, model info widget.)*

This plugin renders the whole reading in **one glance-sized chip**, in the same visual language as the CLI's
bottom bar — bar graph, percent sign and all — and it keeps working **from the first second of a session**
(not just after a turn completes, which is when the live usage stream finally has numbers).

It also gives you the three actions that were previously a keyboard round-trip away:

| Button | What it does |
|---|---|
| `＋` | New chat |
| `■` | Stop the running turn (greyed out when idle) — `session.interrupt` |
| `☰` | Popover with your 12 most recent sessions, each row carrying its live turn state — click to jump |

Clicking the readout itself opens a full breakdown: model, which sessions are using the LLM right now,
`context used / max`, cache hit %, speed, input/output tokens, and session cost.

---

## What you see

| Segment | Meaning |
|---|---|
| `deepseek-v4.1-flash` | model answering this session — read from the gateway's session record, not from the composer picker |
| `▶2 busy` | how many sessions are using the LLM right now (only appears when ≥1) |
| `[████░░░░░░] 42%` | context window used (a `~` prefix means estimated) |
| `12.3k/200k` | absolute prompt tokens vs the model's window |
| `◎ 87%` | prompt-cache hit rate |
| `↑42 t/s` | rolling tokens/second |
| `↑1.2k ↓340` | session input / output tokens |

Everything self-hides: a provider that reports no cache reads simply never shows `◎`, a session with no usage yet
shows just the model name.

---

## Which session is using the LLM?

Send a prompt from two or three chats at once and the question becomes: which one is the GPU (or your API
budget) actually working on? The plugin answers it without leaving the status bar.

**The chip** — `▶N busy` appears right after the model name as soon as any session is not idle. `N` counts the
sessions in `working`, `waiting` or `starting` state.

**Click the chip** — the breakdown opens with the list, one line per busy session: title, model and state.

```
model: qwen3.8-27b
using the LLM now (2):
  ● RealAlt barometer — llama-3.1-8b
  ◔ hk6 bets — qwen3.8-27b (waiting for you)
context: 45.6k / 128k (36%)
cache hit: 88%
speed: 41 t/s
tokens: ↑12.4k ↓3.1k
```

**The `☰` popover** — every row carries a live badge:

| Badge | State | Meaning |
|---|---|---|
| `●` green | `working` | generating a reply or running tools |
| `◔` amber | `waiting` | blocked on a question — an approval, a clarify prompt, sudo, a secret |
| `○` grey | `starting` | admitted and queued; the agent has not started yet |
| *(none)* | `idle` | nothing running |

Data source: the `session.active_list` RPC, polled every 5 seconds. It is the same live feed the app's own
sidebar uses, so the state matches what the desktop shows — including chats that are open in another pane.

### The model name follows the session, not the picker

The model segment used to read `host.state.model`, which is the desktop's **composer picker value** — a UI
preference persisted per connection in localStorage, and (by design) never repainted from the session when a
chat opens. Change the model anywhere but that picker — `/model`, the config file, another surface — and the
chip could sit on the old name indefinitely while the gateway happily ran the new one.

v1.1.1 reads the focused session's model out of `session.active_list` instead, falling back to the picker value
only when the gateway has no row for that session yet. If the two disagree, the chip now tells you what
actually answered your last turn.

> Note this cuts one way only: the picker value is still what a **new** chat inherits as its model override. If
> the picker is stale, the bar shows the truth for the chat in front of you while a new chat would launch on the
> old model — open the picker and reselect the model you want.

---

## Install

### Option A — script (recommended)

```powershell
# from the folder you downloaded this repo into
powershell -ExecutionPolicy Bypass -File install.ps1
```

The script copies `plugin.js` into `<HERMES_HOME>\desktop-plugins\hermes-desktop-statusbar\` (creating the folder),
and prints the exact path it used. Then:

1. In the desktop app press **Ctrl/Cmd + K**
2. Run **Reload desktop plugins**
3. Look at the right end of the status bar

`HERMES_HOME` defaults to `%LOCALAPPDATA%\hermes` on Windows, `~/.hermes` on macOS/Linux — or your
profile folder when you run a named profile. The script honours the variable if it is set.

### Option B — manual

1. Copy `plugin.js` to `<HERMES_HOME>/desktop-plugins/hermes-desktop-statusbar/plugin.js`
   (the **folder name must equal the plugin id** — `hermes-desktop-statusbar`)
2. **Ctrl/Cmd + K → Reload desktop plugins**

No restart, no build step: the desktop app hot-loads plugins from that folder.

---

## Notes & caveats

- Needs a Hermes desktop build that ships the desktop plugin SDK (`@hermes/plugin-sdk`) with
  `host.state.focusedUsage`, `host.state.focusedSessionId`, `host.state.busy`, `host.state.model`, and the RPCs
  `session.stats` (per-session usage snapshot), `session.active_list` (live turn state) and `session.interrupt`.
  Built and verified against the current release line.
- The chip polls `session.stats` and `session.active_list` every **5 seconds** — deliberately slow; both are
  read-only snapshots, and the live stream covers the mid-turn updates.
- `▶N busy` and the `☰` badges only cover sessions on the gateway you are connected to. A turn running on another
  profile or a remote gateway is not listed.
- No data leaves your machine. No telemetry, no network calls of its own, no storage.
- Theme-aware: every colour comes from the app's CSS variables, so it follows light/dark and custom skins.
- If the app shows a "plugin failed to load" toast, the message names the missing capability — the plugin is
  version-guarded by what the host exposes, not by a version number.

### Prefer the built-in items?

You don't need this plugin to see context usage: **right-click the status bar** and tick
*Context usage*, *Cache hit rate*, *Tokens per second*. They're hidden by default. This plugin exists because
those three pills don't show the window size, the token counts, or any actions.

---

## Roadmap

- [ ] Configurable segment order / which segments to show
- [ ] Per-profile colour dot when several profiles are multiplexed
- [ ] Cost-per-day sparkline
- [ ] Optional `◷` latency segment (needs a host field that isn't exposed yet)

Ideas and PRs welcome — this is a single file, keep it that way.

---

## Changelog

### v1.1.1

- **The model name is now the session's real model.** The segment read `host.state.model`, which is the desktop
  composer's picker value — a persisted UI preference the app deliberately does not repaint from the session. A
  model switched via `/model`, the config file or another surface left the chip showing the old name while the
  gateway ran the new one. It now reads the focused session's model from `session.active_list`, falling back to
  the picker value only when the gateway has no row for that session.

### v1.1.0

- **See which session is using the LLM.** A new `▶N busy` segment counts the sessions that are not idle; clicking
  the chip lists each one with its title, model and state (`●` working / `◔` waiting / `○` starting); the `☰`
  popover badges every row with the same state. Data comes from the `session.active_list` RPC, polled every 5 s.
- **Fixed the usage poll.** v1.0 polled `session.usage`, which is an event type, not a verb — every call was
  rejected, so the chip stayed blank until a turn finished. It now polls `session.stats` and gets the context
  figure the moment a session opens.
- The `☰` popover now comes from the live feed, ordered by last activity, instead of the stored list.

### v1.0.0

- First public release: model, context bar + %, used/window, cache hit, tokens/s, in/out tokens; `＋` / `■` / `☰`;
  click-through breakdown with session cost; 5 s polling.

---

## Links

- **Telegram channel** (install notes, updates): <https://t.me/hermes_desktop_plugins>
- **X / Twitter**: <https://x.com/DennisMusk>
- **Instagram**: <https://instagram.com/denissmusk>
- **Releases** (v1.0.0 zip): <https://github.com/denohk/hermes-desktop-statusbar/releases>

## License

MIT. Do whatever you like; attribution appreciated.
