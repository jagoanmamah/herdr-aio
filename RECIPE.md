# AIO

Tools for running many Claude Code, Codex and Antigravity CLI agents in Herdr (Codex accounts and Antigravity: see the README). A small card at the bottom of the sidebar shows the
agent versions and offers one-click update & resume of every agent. A right panel with four tabs shows
**Usage** (plan limits, context, tokens and cost per agent, MCP servers, plugins), **Repo** (git status of every
repository with a safe pull all), **Accounts** (several Claude accounts side by side, each with its login and
limits, and a new agent per account) and **Clip** (texts you save: copy, paste into the last terminal, pin, edit).

![AIO](preview.png)

This recipe covers six mods: `aio-update`, `aio-usage`, `aio-repos`, `aio-accounts`, `aio-clipboard`, `aio-tabs`. For a plain
install, follow the README. Herdr's own mod rules are in `~/.config/herdr-app/AGENTS.md`.

Before adding: these mods reach the network (registry.npmjs.org, your git remotes, api.anthropic.com for plan limits with
each account's own Keychain token), run programs (`claude`,
`codex`, `git`, `herdr-core`, `lsof`, `ps`) and read files outside their folder (Claude Code and Codex
session files, `~/.claude.json`, the repositories you watch) and use the clipboard (aio-clipboard reads it on *+ From
clipboard* only; its list lives in Herdr's persisted shared state).

## Layout (shared by all mods)

- Shipped layouts are read-only: work on a clone (`layout.clone {name: "main", as: "main-aio"}`).
- **Sidebar**: block `{ "id": "aio-update", "type": "block", "size": { "px": 38 }, "content": { "mod": "aio-update" } }`
  in the sidebar column, before `sidebar-footer`.
- **Right panel**: a stack `aio-right` as the last child of the root row (290 px, min 220, max 480),
  `active: "aio-usage"`, children = blocks `aio-usage`, `aio-repos`, `aio-accounts`, `aio-clipboard`, and a header
  `{ "content": { "mod": "aio-tabs", "props": { "stack": "aio-right", "tabs": [{ "id", "label" }, ...] } }, "height": 36, "position": "top" }`.
  The full JSON is in the README.
- Every mod uses `"place": "none"` and is placed by the layout. Language for all of them: shared `aio.lang`
  (`en` / `id`), switched in the update dialog; default from the system language.
- Colors for levels everywhere: green `#22c55e` below 60 %, yellow `#facc15` from 60 %, red `#ef4444` from 85 %.

---

## aio-update — sidebar card + dialog

![aio-update](docs/update.png)

### What you see
- **Card** (38 px block, 10 px side padding): a 28 px row, 7 px radius, 1 px border; a 7 px status dot,
  the versions (`Claude 2.1.x · Codex 0.x`, or `Claude Code 2.1.x` without Codex) in 12 px, truncated, with a
  tooltip; a pill on the right: `✓` / `latest ✓` on `raised`, or highlighted on `solid` in semibold:
  `Update` (the title then reads `Claude 2.1.337 → 2.1.340` or `Codex … → …`), or `<n> need restart`. Highlighted ⇒ `accent` border and `selected` background.
  Dot: `done` up to date, `accent` update, `working` restarts pending, `blocked` check failed, `idle` checking.
- **Dialog** (640×600, `popover`): title "Updates" with an `EN | ID` switch; one card each for Claude Code, Codex and
  Antigravity (when installed) and "AIO mods": name, `Installed <version>`, and `New version X` (accent border) or
  `Up to date ✓`; "AIO mods" also lists the new commits and an **Update AIO** button when there is one. Then "Running
  agents (n)" (name, a `needs restart` tag when old, Ready / Working / Needs your answer; tooltip: terminal and version),
  "Outside Herdr (n)" (listed only) and a short note. Buttons "Check again", "Close" and, only when there is something
  to do, the primary one (`Update to Claude Code X`, `Restart n agents`). While running: a status line, the agents it
  waits for with *Restart now*, and the log (Menlo 11 px).

### How it behaves
- `updater.sh status` on start and every 10 min: `claude --version` vs npm dist-tag `latest` of
  `@anthropic-ai/claude-code` (`CLAUDE_UPDATE_CHANNEL=stable` to follow `stable`); `codex --version` vs
  `@openai/codex` `latest`; Claude sessions from `<account dir>/sessions/<pid>.json` for every account
  (`aio-accounts/accounts.sh dirs`); Codex = Herdr terminals whose foreground program is `codex`.
- A Codex is outdated when it started before the installed `codex` file last changed (`ps -o etime` vs `stat`).
- One toast per distinct state (shared `aio.notified`), action `mod.open {name: "aio-update"}`.
- The primary button runs `updater.sh run` in a background herdr-core terminal (`hc run --bg --rm --no-parent`):
  1. `claude update` / `codex update` when newer; every `codex` on PATH (unique real file) counts, the installed
     version is the oldest one, and each behind install is updated with the `npm` in its own folder;
  2. each Claude agent older than the installed version: wait until its session status is `idle`, check Herdr's
     status is `idle` or `done`, `hc send /exit` (fallback `ctrl+c ctrl+c` after 15 s), then type
     `cd <cwd> && [CLAUDE_CONFIG_DIR='<account dir>'] claude <original flags> --resume <id>`; if claude ran
     without a shell, open a new kept terminal with the same `herdr.space`/`herdr.tab` labels;
  3. each outdated Codex: wait until idle (Herdr says idle/done, or its rollout file is quiet for 60 s),
     `/quit` (same fallback), then `codex resume <id>` (id from the open `rollout-*.jsonl` via `lsof`), or
     it is left alone when that id cannot be told for sure;
  4. repeat every 10 s until nothing is left, then log `=== done ===`.
- The dialog polls `data/aio-update.log` every 3 s while running.

### Built from
- `mod.json`: overlay 640×600, palette entry `mod.open {name: "aio-update"}`.
- `main.js`: one `View`; `props().overlay` ⇒ dialog, else card. `exec`, `hc`, `readTextFile`, `notify`,
  `openOverlay`, `closeOverlay`, `shared`/`setShared`, `theme`, `appHome`, `checking`, `cx.timer.every`.
- `updater.sh`: `status`, `run [--no-update]`, `restart <terminal>`, `restart-codex <terminal>`,
  `move <terminal> <account>` (used by aio-usage, see *Move* there).

### Watch out
- `hc send` from inside a Herdr terminal wraps text as `<hc from="tN">…</hc>`: unset `HC_SCOPE`,
  `HC_TERMINAL_ID`, `HC_TERMINAL_SOCKET` first, or `/exit` arrives as a chat message.
- `hc send --if idle` fails when Herdr's status is `done`; accept `idle` and `done`.
- Herdr reports no status for Codex; use the rollout-file heuristic.
- Herdr runs with a GUI `PATH`: look for `codex` in nvm / volta / fnm / bun folders too.
- `--continue` is not used: agents sharing a folder would all reopen the same latest session.
- After the exit, check whether the terminal is still live: a pane reopened by an earlier update (`bash -lc`) closes with
  the agent, so it needs a new pane again.
- Unsent text in the input box would be glued to `/exit` and sent: such an agent is waited for ("unsent text"), and only
  *Restart now* drops it. Grey suggestions look the same on screen; they vanish when a letter is typed (`has_draft`).
- Resume flags: `claude --help` says which flags take values (`claude-flags.jq`), so the first prompt can be told apart
  and dropped, with `--session-id`, `--fork-session` and the like (`resume-args.jq`). Else it would be sent twice.
- A session must be resumed with the account (`CLAUDE_CONFIG_DIR`) it was made in; its transcript lives there.
- `~/.claude/sessions/*.json` and Codex rollout files are internal formats and may change.

### Done when
- `updater.sh status` prints `installed`, `latest`, `herdr`, `outside`, `codex`.
- `updater.sh restart <t>` on an idle Claude brings it back with `--resume <same id>` and its history.
- With a fake newer `latest`, the card highlights, a toast appears, the dialog marks every agent ↻.

---

## aio-usage — Usage tab

### What you see
Header "Agent usage" with ↻. Then:
- **Plan limits** card: `5 hours` and `Weekly` bars with % and reset time (`HH:MM`, or `Day HH:MM`). Groups
  `CLAUDE` / `CLAUDE · <ACCOUNT>` (one per account with data) and `CODEX`. Without data: a hint to set the statusLine.
- `Total`: tokens of all agents and the Claude cost.
- **Active sessions (n)** and **Outside Herdr (n)**: a card per agent: status dot, tab or session name, model
  (`opus 5.5`), space or folder (`· <account>` when not default), a context bar `42% · 318k / 1M`, then
  `11M tok · $6.84 · 1 sub-agent`. Codex cards carry a `CODEX` tag and `cost n/a`. Click ⇒ `pane.focus`.
- **MCP servers** card: `<account> · <folder>` of the focused Claude agent (else the last one focused), groups Active / Failed / Needs login / Disabled (collapsible; active and
  failed open), kind (`claude.ai`, `remote`, `local`), "checked N min ago".
- **Plugins** card: Installed (open) and Built-in (folded), green dot when enabled, version or 🔒.

### How it behaves
- `usage.sh` every 15 s while the window is visible and the Usage tab is on screen; MCP (`mcp.sh`, ~8 s) every 5 min; plugins every minute.
  Both run with the agent's `CLAUDE_CONFIG_DIR` (`--config <dir>`), only for the focused agent; results are kept per account + folder.
- Per Claude session: transcript `<account dir>/projects/*/<id>.jsonl` plus `subagents/*.jsonl`, deduplicated
  by message id, tokens per model; context = last main-thread usage. The statusLine snapshot
  (`<account dir>/statusline-cache/<id>.json`, written by `statusline.sh`) wins for context %, window and cost.
- Cost when no snapshot: list prices per MTok in `prices.js` (a model not listed has no price, never that of an older version) (cache writes 1.25× / 2× input, fast mode ×2).
- Codex: each `codex` process, its open `rollout-*.jsonl` (`lsof`), last `token_count` event:
  `total_token_usage`, `last_token_usage.input_tokens` as context, `model_context_window`, `rate_limits`
  (sorted into 5 h / weekly by `window_minutes`, `codex-limits.jq`; per account by `codex-limits.sh <CODEX_HOME>`).
- Antigravity: `agy-statusline.sh` writes one snapshot per `agy` process, `agy-session.jq` reads it.

### Built from
- `usage.sh`, `session-usage.jq`, `codex-usage.jq`, `statusline.sh`, `mcp.sh` (`claude mcp list`, names only,
  never commands or URLs), `plugins.sh` (`claude plugin list --json`), `main.js`.
- statusLine in `~/.claude/settings.json`: `bash ~/.config/herdr-app/mods/aio-usage/statusline.sh`, refresh 60 s.
  `statusline.sh` writes to `${CLAUDE_CONFIG_DIR:-~/.claude}/statusline-cache/` so each account keeps its own.
- `live-limits.sh <account dir>` (run by `usage.sh` for every account in parallel, throttled to once per 3 min with
  `statusline-cache/.live-try`): Keychain `Claude Code-credentials` (~/.claude) or `Claude Code-credentials-<sha256(dir)[0:8]>`,
  skipped when the access token is expired (never refreshed), `GET https://api.anthropic.com/api/oauth/usage`
  (`anthropic-beta: oauth-2025-04-20`, undocumented, the endpoint behind `/usage`) → `statusline-cache/_live.json` in the
  snapshot shape (`five_hour`/`seven_day` `utilization` → `used_percentage`, ISO `resets_at` → epoch, `limits_at` = now).
  `limits.jq` takes the newest `limits_at`, so live numbers win over a stale reply; on any failure the old file stays.

- statusLine snapshots carry `account_email` (`oauthAccount.emailAddress` of the account's `.claude.json` at capture).
  Plan limits use only snapshots of the email logged in now (unstamped ones only while none is stamped), so a
  `/login` with another account never shows the old account's numbers. The card shows that email.
- A snapshot also carries `limits_at`: when a reply last brought limits (API time or a limit changed, `snapshot.jq`).
  A plain refresh keeps the previous `limits_at` and `account_email`, since it rewrites old numbers every minute.
  The newest `limits_at` wins (`limits.jq`, also used by `aio-accounts`), never the newest `captured_at`.
- Other accounts: one line each, `<name> [most quota left] <5h%> <7d%>`, click to unfold. Rules in `quota.js`: quota
  left = 100 - the fuller window; a suggestion needs 15% left, more than the current account, and another email.
- Quota warning: `usage.sh limits` (0.2 s) every 60 s, also while another tab is shown; toast at 85% for accounts with a
  reply in the last 10 min, once per email + window until it resets (shared value `aio.quotaWarned`).
- **Move** (Claude only; states in `move.js`): `Move` beside the suggestion, or *Move the open agent here* on an unfolded
  account; second click within 6 s. Runs `aio-update/updater.sh move <terminal> <account>`, which answers `{wait}`,
  `{error}` or `{ok, file, folder, argv}`. On `wait` (agent not idle) it tries again every 5 s for at most 30 min;
  *Cancel* stops it and removes a copy made meanwhile. Refused: unsent text, no messages yet, account not logged in.
  The transcript is copied to `<other account>/projects/<same folder name>/<new id>.jsonl` with only `sessionId`
  changed, then `tab.new` runs `claude --resume <new id>` with the original flags. The old tab and transcript stay.
  When the old account has project memory, `moved-note.jq` adds its path to `--append-system-prompt` (joined with the
  person's own text or `-file`; a second move keeps the first note).
- **Context warning** (Claude; rules in `context.js`): checked with the quota warning every 60 s. `full` at 80% of the
  context, again only after it fell below 60%; `idle` for an idle agent with 200k tokens or more, 44 to 54 min after its
  status last changed, once per idle period. Toast action `pane.focus`; shared value `aio.ctxWarned`.
- A window whose `resets_at` has passed shows `—` and an empty bar; limits older than 10 min show their age.
- Plan card groups = accounts with limits or running agents; the account of the focused agent (`agents()`
  `.focused` → session `terminal`) is listed first in the accent color with "this agent". A group without limits
  shows "Shown after the next Claude reply".

### Watch out
- macOS bash is 3.2: no associative arrays (terminal map is a `"pid:terminal"` string).
- `used_percentage` of the context is relative to the auto-compact threshold, not the full window.
- statusLine limits only change when an agent gets a reply; `live-limits.sh` covers idle Claude accounts.
- Elements have no `.map()`: build a card in a variable and add children in a loop.

### Done when
- `usage.sh | jq` lists every running agent with `account`, plus `accounts`, `codexAccounts`, `codex`, `agy`, `agyAccount`.
- The tab shows plan limits, one card per agent, MCP and plugin cards.

---

## aio-repos — Repo tab

### What you see
Header "Repositories", a primary **Pull all** button (tooltip explains it) and ↻ (tooltip: last fetch).
Filter `All | Needs attention (n)`, a one-line summary `7 repos · 1 changed · 1 behind` (plus "Fetching…").
One row per repo: dot (green clean, yellow changes / ahead / no upstream, red behind / fetch error /
rebase-merge), the repo name, chips `~3` (uncommitted), `+1` (untracked), `↑2`, `↓4`; second line: branch and
the parent folder. Hover shows `×` (hide). A pull result card lists updated / failed / skipped with reasons.
A **Watched folders** card with `+`, `remove`, and the hidden repos to show again.

### How it behaves
- Watched folders: saved ones, else the Herdr spaces' folders, else the terminals' working folders (not home);
  nested folders are dropped. `repos.sh scan <depth 5> <roots>` (skips node_modules, vendor, .venv, dist, build, .next, Pods).
- A 3 s tick does the work only while the Repo tab is on screen (`onScreen`: no hidden node and every stack on the
  way shows it; Herdr keeps hidden stack children running). Local status every 30 s; on load: status first, then `fetch`; fetch again every 15 min or on ↻; rescan every 10 min.
- `fetch`: 4 in parallel, 60 s timeout, `GIT_TERMINAL_PROMPT=0`, ssh `BatchMode`; failures shown per repo.
- **Pull all** (`repos.sh sync`; a repo whose fetch failed counts as failed, not up to date): fetch, then `git merge --ff-only @{upstream}` (no second network round) on each repo that is clean,
  has an upstream and no rebase/merge.
- Pull all skips a repo with a `working` or `blocked` agent in it ("an agent is working in it"); agents working in a folder above
  the repos are mentioned at the first click, since the repo they use cannot be told.
- Click a repo ⇒ `pane.focus` a live non-agent terminal whose cwd is the repo, else `tab.new {folder, name}`.
- Pull all needs a second click within 6 s; it and ↻ act on the group filter shown; a click while another job
  runs is queued. Fetch errors show the first `fatal:`/`error:` line (or "timed out after 60 s").
- Settings `data/aio-repos.json`: `{roots, hidden, depth, group, filter}`, written with `writeTextFile` (expected snapshot).

### Watch out
- Don't count repos without a status yet as "needs attention".
- Never merge, rebase, stash or reset.
- Worktrees of one repository are fetched once: parallel fetches fail on the shared refs ("cannot lock ref").
- `GIT_OPTIONAL_LOCKS=0`: the 30 s status must not take `index.lock` while an agent commits.

### Done when
- `repos.sh status <repo>` prints branch, ahead/behind, dirty, untracked, state; the tab lists every repo.

---

## aio-accounts — Accounts tab

### What you see
Header "Claude accounts", `+ Account`, a primary `+ Agent` (default account) and ↻. An inline form for a name
(letters, numbers, `-`, `_`, max 24) with a "reuse settings" checkbox, Save / Cancel. One card per account:
dot (green logged in), name, `DEFAULT` tag (accent border), `+ Agent` or a primary `Log in`; email · org
(or "not logged in" in yellow); 5h and 7d mini bars; "n agents" and under it one row per agent of that account (`space / tab` as in
Herdr's sidebar, click focuses it; "outside Herdr · <folder>" when no Herdr terminal runs it). Hover: Make default, Rename, Remove (asks
"Sure?" first).

### How it behaves
- An account is a `CLAUDE_CONFIG_DIR` folder; `default` is `~/.claude` (with `~/.claude.json`); others live in
  `~/.claude-accounts/<name>` with their own `.claude.json`. List in `data/aio-accounts.json`:
  `{accounts: [{name, dir}], defaultAccount, share, mainName}`.
- `accounts.sh status` every 30 s while the Accounts tab is on screen: login from `.claude.json` → `oauthAccount` (email, org), live interactive
  sessions in `<dir>/sessions`, plan limits from `<dir>/statusline-cache` with `aio-usage/limits.jq` (current login only). Each session pid is matched to the Herdr
  terminal whose `hc get <t>` `foreground.pid` equals it; `labels.where` gives `space / tab` (`agentList`).
- Add: `accounts.sh init <dir> [share]` then `tab.new {argv: ["env", "CLAUDE_CONFIG_DIR=<dir>", "claude"]}` so the
  person types `/login`. Share: copy `settings.json`, write `.claude.json` with only `mcpServers`, symlink
  `CLAUDE.md`, `RTK.md`, `skills`, `agents`, `commands`, `plugins`, `output-styles`. Never copy login or history.
- `+ Agent` ⇒ `tab.new` in the focused folder with that account (`claude` for default).
- Every 3 s its agent tabs are renamed (`tab.rename`) to `<terminal title> · <account>`, at most 60 characters of
  title; generic titles and paths give `claude · <account>` (`tab-names.js`). Its tabs: named `claude · X` or
  `login · <account>`, or still carrying a name it gave (shared value `aio.tabs`). A typed name is never changed.
- *Remove* needs a second click within 6 s (so does *Clear* in aio-clipboard).
- Rename changes only the label; Remove only drops it from the list; the folder stays. The main account keeps
  the id `default` everywhere (scripts, `defaultAccount`, session `account`); its shown name is `mainName` in
  `aio-accounts.json` (`default` clears it). aio-usage shows it via `accounts[].label`.
- `accounts.sh dirs` (`name<TAB>dir`) is what aio-usage and aio-update read.

### Watch out
- `tab.new {argv}` runs inside the person's interactive shell, which stays open after the agent exits.
- The account of a running claude can be read from its environment (`ps eww -p <pid>`), and its session file
  sits in that account's `sessions/` folder.
- claude.ai connectors belong to each account and must be connected again there.

### Done when
- `accounts.sh status` lists `default` with email, org and limits; a new account appears as "not logged in"
  with `Log in`, and after `/login` shows its own email and limits.

---

## aio-clipboard — Clip tab

### What you see
Header "Clipboard" with a `Clear` link (only when there are unpinned entries; second click `Sure?`). A box
(surface card, `accent` border while editing): a textarea (auto-grow 2–8 rows, placeholder "Type or paste a text
to keep…"), a red error line when needed, `+ From clipboard` (or `Cancel` while editing) on the left and a
primary `Save` / `Update` on the right. Then a search input (when the list isn't empty), "Nothing saved yet…",
and `PINNED` / `SAVED` groups. Each entry: a card (`accent` border when pinned) with a one-line preview
(newlines as ` ⏎ `, 300 chars) and a meta line `18 chars` / `2 lines`, which turns green `Copied` / `Pasted` for
1.2 s. On hover: `Paste` (tooltip: target terminal), `Pin`/`Unpin`, `Edit`, `×`. Card tooltip: the full text.

### How it behaves
- **Nothing is added on its own**: no clipboard watching. Entries come from Save (the box, also the textarea's
  submit) or `+ From clipboard` (`cx.read_from_clipboard()` once).
- State: shared `aio.clip` = `{v: 2, items: [{text, at, pinned}]}`, newest first; a state without `v: 2` (the
  first version, which logged every copy) is reset to empty.
- Refuse blank text, text over 20,000 chars ("Too long") and a text already listed ("Already in the list").
- Click ⇒ `cx.write_to_clipboard(text)`. Paste ⇒ the same, then `pane.focus {terminal: <terminal focused last>}`
  (polled from `focused()` every second) and `terminal.paste`. Links call `cx.stop_propagation()`.
- Edit puts the text in the box; Update replaces that entry. Clear removes all but pinned entries.

### Done when
- Copying text elsewhere adds nothing; Save adds the box text at the top; Paste puts it into the last terminal.

---

## aio-tabs — tab strip

- Props `{ stack, tabs: [{ id, label }] }`, read with `props()`. Active tab = the stack's `active` in the live
  `layout()`. Click ⇒ `layout.select {stack, child}`. Equal-width tabs, the active one on `selected` in semibold.
- Watch out: a stack's `"header": "tabs"` string is rejected by Herdr ("expected struct Header"); use a header
  object with this mod.
