# AIO Update (Claude Code + Codex)

A small card at the bottom of the sidebar shows the installed Claude Code version and whether
it is the latest. When a new version comes out, the card lights up and a toast offers the update. One
click updates Claude Code, restarts every Claude agent running in Herdr, and resumes each one in its own
session (`claude --resume <id>`), so no conversation is lost. With many agents open this replaces
quitting and resuming them one by one.

![Claude Code Update](preview.png)

## What you see

- **Sidebar card**: a 38 px block placed in the sidebar column, just above the "This computer" footer.
  Inside, with 10 px side padding, a 28 px high row with 7 px corner radius and a 1 px border:
  - a 7 px status dot: `done` color when everything is up to date, `accent` when an update exists,
    `working` when agents still run an older version, `blocked` when the check failed, `idle` while checking;
  - `Claude Code <installed version>` in 12 px `foreground`, truncated;
  - a pill on the right (10.5 px text, 5 px radius): `latest ✓` on `raised`/`muted`, or, highlighted
    on `solid`/`solid_foreground` in semibold: `Update <latest>` or `<n> need restart`.
  - When highlighted, the row's border is `accent` and its background `selected`; otherwise
    `border` and `surface`. Hover: `hover` background. Tooltip: "Click for agents & update".
- **Dialog** (620×500, `popover`, 18 px padding):
  - Title "Update Claude Code" (15 px semibold), with an `EN | ID` language switch at the right.
  - Summary line: `Installed X · Latest Y · update available | up to date` (12 px `muted`; `blocked` for errors).
  - "Agents in Herdr (n) — restarted automatically": one row per Claude terminal in Herdr: terminal
    address (`dim`), session name, status (`idle` color or `working` color), version (`blocked` with ↻ when
    older than the target, else `done`).
  - "Outside Herdr (n) — restart by hand": the same rows for Claude sessions in other terminals (pid instead
    of address); they are only listed.
  - A one-line explanation of what a restart does (11 px `dim`).
  - Buttons on the right: "Check again", "Close", and the primary action: `Update to X & restart all`,
    `Restart n agent(s)`, or a disabled `Nothing to do`.
  - After the action starts, the list is replaced by a status line and the live log (Menlo 11 px on
    `background`, last 16 lines).

## How it behaves

- On start and every 10 minutes the card runs `updater.sh status`, which compares `claude --version` with
  the npm dist-tag `latest` of `@anthropic-ai/claude-code` (set `CLAUDE_UPDATE_CHANNEL=stable` to follow
  `stable`), and lists Claude sessions from `~/.claude/sessions/<pid>.json`, split into Herdr terminals
  (`hc ls` + `hc get`, foreground program `claude`) and the rest.
- When there is something to do (newer version, or agents older than the installed version), it posts one
  toast per distinct state (remembered in shared `claudeUpdate.notified`). Clicking the toast or the card
  opens the dialog (`mod.open {name: "aio-update"}`); the command palette has
  "Claude Code: check for update & restart all agents".
- The primary button starts `updater.sh run` in a background herdr-core terminal
  (`hc run --bg --rm --no-parent`), so closing the dialog doesn't stop it. It:
  1. runs `claude update` if a newer version exists;
  2. for each Herdr agent older than the installed version: waits until the session's status is `idle`
     (agents that are working are never interrupted), checks Herdr's status is `idle` or `done`, sends
     `/exit` (`hc send`), falls back to `ctrl+c ctrl+c` after 15 s, then types
     `cd <cwd> && claude <its original flags> --resume <session id>` into the same shell. If the terminal ran
     `claude` without a shell, the pane closed with it, so it opens a new kept terminal with the same
     `herdr.space`/`herdr.tab` labels;
  3. repeats every 10 s until no agent is left on the old version, then writes `=== done ===`.
- The dialog polls the log (`data/aio-update.log` in the app home) every 3 s while running.
- Language: `EN`/`ID` switch, saved in shared `claudeUpdate.lang`; default from the system's first language.

## Built from

- `mods/aio-update/mod.json`: `"place": "none"`, overlay 620×500, one palette entry (`mod.open`).
- `mods/aio-update/main.js`: one `View`. `props().overlay` set ⇒ dialog, else the card. Uses `exec`
  (the script), `hc` (start the run), `readTextFile` (the log), `notify`, `openOverlay`, `closeOverlay`,
  `shared`/`setShared`, `theme`, `appHome`, `checking`, `cx.timer.every`.
- `mods/aio-update/updater.sh` (bash): `status`, `run [--no-update]`, `restart <terminal>`. Needs `curl`,
  `jq`, `herdr-core`, `claude`. It reaches the network (registry.npmjs.org) and runs `claude update`.
- Layout: a block `{ "id": "aio-update", "type": "block", "size": { "px": 38 }, "content": { "mod": "aio-update" } }`
  inserted into the sidebar column of a clone of `main` (`layout.clone {name: "main", as: "main-claude"}`),
  before `sidebar-footer`. Shipped layouts are read-only, so a clone is needed.

## Watch out

- `hc send` from inside a Herdr terminal wraps the text as `<hc from="tN">…</hc>`, so Claude receives
  `/exit` as a chat message instead of a command. The script unsets `HC_SCOPE`, `HC_TERMINAL_ID` and
  `HC_TERMINAL_SOCKET` first; keep that.
- `hc send --if idle` fails for agents whose Herdr status is `done` (finished while unseen); accept both
  `idle` and `done`.
- With `"place": "bottom"` Herdr docks an extra full-width copy under the whole window; use `"none"` and
  put the block in the layout yourself.
- `~/.claude/sessions/<pid>.json` (sessionId, cwd, version, status) is Claude Code's internal, undocumented
  state. A future Claude Code may change it; then the list comes up empty and nothing is restarted.
- `--continue` is not used on purpose: agents sharing a folder would all reopen the same latest session.
- Only Claude sessions running inside Herdr can be restarted; others are listed for a manual restart.
- A draft typed in an agent's prompt is waited for by `hc send`; the `ctrl+c` fallback would clear it.
- Background tasks inside a Claude session (sub-agents, `/loop`) stop when it exits; that is why only idle
  sessions are restarted.
- macOS tested. Linux should work (no macOS-only calls except reading the system language, which falls back to `$LANG`).

## Done when

- `herdr-app check mods/aio-update` passes and the card shows `Claude Code <version>` with `latest ✓`.
- `mods/aio-update/updater.sh status` prints JSON with `installed`, `latest`, `herdr`, `outside`.
- `updater.sh restart <terminal>` on an idle Claude terminal makes it exit and come back with
  `claude --resume <same id>` and the conversation history visible.
- With a fake newer `latest`, the card shows `Update X` highlighted, a toast appears, and the dialog lists
  every agent with ↻.
