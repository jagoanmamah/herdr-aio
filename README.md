# AIO — agent tools for Herdr

AIO is a set of [Herdr](https://herdr.dev) mods for people who run many coding agents at once:
**Claude Code**, **Codex CLI** and **Antigravity CLI** (`agy`). English / Bahasa Indonesia.

| Mod | Where | What it does |
|---|---|---|
| `aio-update` | sidebar card + dialog | Checks Claude Code, Codex and Antigravity versions, updates them, and restarts every agent in Herdr back into its own session. |
| `aio-usage` | right panel, **Usage** tab | Plan limits, context fill, tokens and cost per agent, MCP servers, plugins. |
| `aio-repos` | right panel, **Repo** tab | Git status of every repository under the watched folders, with a safe "pull all". |
| `aio-accounts` | right panel, **Accounts** tab | Several Claude and Codex accounts side by side, and the Antigravity login: login, limits, new agent per account. |
| `aio-clipboard` | right panel, **Clip** tab | Texts you save yourself: copy with one click, paste into the last terminal, pin, edit. |
| `aio-tabs` | right panel header | The tab strip of the right panel. |

![preview](preview.png)

## Requirements

- macOS, [Herdr](https://herdr.dev) (the app and `herdr-core`)
- `bash`, `curl`, `jq` (`brew install jq`), `git`
- Claude Code; Codex CLI and Antigravity CLI are optional (used when installed)

## Install

The easy way: ask the agent in your Herdr *"install the herdr mods from https://github.com/jagoanmamah/herdr-aio,
following its README"*. [RECIPE.md](RECIPE.md) describes every mod in detail for agents that install or rebuild them.
By hand:

**1. Copy and check the mods**

```sh
git clone https://github.com/jagoanmamah/herdr-aio && cd herdr-aio
for m in aio-update aio-usage aio-repos aio-accounts aio-clipboard aio-tabs; do
  cp -R "mods/$m" ~/.config/herdr-app/mods/
  herdr-app check ~/.config/herdr-app/mods/$m
done
chmod +x ~/.config/herdr-app/mods/aio-*/*.sh
```

**2. Use your own copy of the layout** (shipped layouts are read-only)

```sh
herdr-app do layout.clone '{"name":"main","as":"main-aio"}'
herdr-app do layout.switch '{"name":"main-aio"}'
```

**3. Add the blocks to `~/.config/herdr-app/layouts/main-aio.json`**

Sidebar card: in the sidebar column, just before `"sidebar-footer"`:

```json
{ "id": "aio-update", "type": "block", "size": { "px": 38 }, "content": { "mod": "aio-update" } }
```

Right panel: as the last child of the root row (after the work area):

```json
{
  "id": "aio-right", "type": "stack", "active": "aio-usage",
  "size": { "px": 290 }, "min": 220, "max": 480,
  "header": {
    "content": { "mod": "aio-tabs", "props": { "stack": "aio-right", "tabs": [
      { "id": "aio-usage", "label": "Usage" },
      { "id": "aio-repos", "label": "Repo" },
      { "id": "aio-accounts", "label": "Accounts" },
      { "id": "aio-clipboard", "label": "Clip" }
    ] } },
    "height": 36, "position": "top"
  },
  "children": [
    { "id": "aio-usage", "type": "block", "content": { "mod": "aio-usage" } },
    { "id": "aio-repos", "type": "block", "content": { "mod": "aio-repos" } },
    { "id": "aio-accounts", "type": "block", "content": { "mod": "aio-accounts" } },
    { "id": "aio-clipboard", "type": "block", "content": { "mod": "aio-clipboard" } }
  ]
}
```

Drop any tab you don't want (from both `tabs` and `children`). `herdr-app status` shows layout errors.

**4. Claude Code statusLine** (for plan limits, exact context and cost). In `~/.claude/settings.json`:

```json
"statusLine": { "type": "command", "command": "bash ~/.config/herdr-app/mods/aio-usage/statusline.sh", "refreshInterval": 60 }
```

Antigravity (optional): press **Connect** in the Accounts tab, or add this to `~/.gemini/antigravity-cli/settings.json`,
then restart `agy`. Its status, quota, tokens and conversation id come only from here:

```json
"statusLine": { "type": "command", "command": "bash ~/.config/herdr-app/mods/aio-usage/agy-statusline.sh" }
```

The Claude one also prints a short line under the prompt: `ctx 28% · $12.40 · 5h 23% · 7d 41%`.

### Command palette

Type *AIO* in the palette:

| Command | Does |
|---|---|
| AIO: check agent updates & restart agents | opens the update dialog |
| AIO: show agent usage | shows the Usage tab |
| AIO: show repositories | shows the Repo tab |
| AIO: agent accounts | shows the Accounts tab |
| AIO: clipboard history | shows the Clip tab |
| AIO: show / hide right panel | toggles the right panel |

### Language

English or Bahasa Indonesia: use the `EN | ID` switch in the update dialog (click the sidebar card). All AIO
panels follow it. The default comes from the system language. Tab labels come from the layout (`tabs[].label`),
so rename them there.

## aio-update — update & resume

![Update card and dialog](docs/update.png)

- The sidebar card shows the installed versions (`Claude 2.1.x · Codex 0.x`) and lights up when an update is out
  or agents still run an old version; a toast offers it. Click it for the dialog.
- **Update to …** (or **Restart n agents** when only restarts are left): `claude update` / `codex update` when needed (when Codex is installed more than once,
  e.g. nvm and Homebrew, every install is listed and updated with the npm next to it), then for each agent:
  wait until idle → `/exit` (Codex: `/quit`) → resume the same session:
  `claude --resume <id>` with its original flags (not its first prompt), `codex resume <id>` (left alone when its session cannot be told for sure).
  Working agents are never interrupted. It runs in the background; the dialog can be closed.
- An agent with unsent text in its input box is waited for; send or clear the text, or press **Restart now** (drops it).
- Agents of another account are resumed with the same `CLAUDE_CONFIG_DIR` / `CODEX_HOME`.
- Antigravity: `agy update`, then `/exit` and `agy --conversation <id>`. An agent without the
  statusLine is listed but not restarted, because its conversation is unknown.
- Codex and Antigravity keep their original flags too (not the first prompt, `--image` or `--worktree`). Their unsent
  text is found by typing one letter and taking it back; when that is not conclusive the agent is waited for.
- Agents outside Herdr are listed for a manual restart.
- Herdr reports no busy/idle state for Codex, so a Codex agent counts as idle once its session file has been
  quiet for 60 s.
- `CLAUDE_UPDATE_CHANNEL=stable` compares with the npm `stable` tag instead of `latest`.
- Log: `~/.config/herdr-app/data/aio-update.log`.
- **AIO update check**: once a day it also checks this repository on GitHub. When a newer AIO is out, the card
  shows `AIO <old> → <new>`, a toast is posted once, and the dialog lists the new commits with an **Update AIO**
  button (copies the new mods into Herdr, which reloads them live; your own edits in these mods are overwritten).
  "Check again" in the dialog checks right away. Local edits on an up-to-date install never count as an update.
  `AIO_REPO` / `AIO_BRANCH` point it at a fork. State: `~/.config/herdr-app/data/aio-self.json`.

## aio-usage — Usage tab

- **Claude | Codex | Antigravity** at the top picks whose limits and agents are shown. It follows the agent you open; a
  choice by hand stays until you open another agent. MCP servers and plugins are shown for Claude only.
- **Plan limits**: 5-hour and weekly use with reset time, per Claude account and for Codex, with the email of the
  login they belong to. With several accounts in use, the account of the agent you're looking at comes first,
  marked "this agent"; an account whose agents haven't had a reply yet says so. After `/login` with another account the old numbers are dropped; the new account's
  appear within a few minutes, or after its first reply.
  Your account is shown in full; the others take one line each (5-hour %, weekly %), click to unfold.
- **Codex** limits are shown per account and come from its newest session files (its last reply). **Antigravity** shows
  every quota bucket it reports, under its own names.
- **Quota warning** (Claude and Codex, each among its own accounts): when an account in use passes 85%, a toast says so once per window and names the account with the
  most quota left; click it to open an agent there. The panel marks that account and offers **+ Agent**. When every
  other account is used up, both say which one is back first.
- **Move** (Claude): when the account of the open agent passes 85%, **Move** takes its conversation to the account with the
  most quota left; for any other account, unfold it and choose **Move the open agent here**. AIO waits until the agent is
  idle (at most 30 minutes, **Cancel** stops it), copies the conversation under a new session id and opens it in a new tab, same folder and flags. The old tab and
  conversation stay; continue in one of them only. The first message there reads the whole conversation again. Project memory is
  kept per account, so the moved agent is pointed to the memory of the account it came from. claude.ai connectors are
  those of the new account. Check your organization's policy before moving work between accounts.
- **Context warning** (Claude): a notification before Claude Code summarizes a conversation by itself, also while another tab
  is shown; click it to go to the agent. It comes at 80% of the context, and for an idle agent with more than 200k tokens
  about 45 minutes after its last reply, as Claude Code usually summarizes those just before the hour is over.
- Colors: green below 60%, yellow from 60%, red from 85%. A window past its reset shows `—` until the next reply; numbers
  older than 10 minutes show their age ("as of 20 h ago").
- **Per agent**: context fill (`% · tokens / window`), total tokens of the session (including sub-agents),
  estimated cost. Click an agent to focus it.
- Cost is an estimate at API list price, not a bill; Codex shows tokens only (no price table).
- **MCP servers**: health (active, failed, needs login, disabled) for the account and folder of the agent you're looking
  at, checked every 5 minutes. Display only.
- **Plugins**: installed and built-in plugins of that same account, refreshed every minute. Display only.
- Refresh: agents every 15 s while the window is visible. Claude plan limits come with each reply and are
  also read from Anthropic, at most every 3 min per account; Codex and Antigravity limits change only with a reply.

## aio-repos — Repo tab

- Every git repository under the watched folders: branch, uncommitted files (`~`), untracked files (`+`),
  commits not pushed (`↑`), commits to pull (`↓`), rebase/merge/detached markers. Click a repo to go to a terminal already in it, else a new tab opens there.
- Group filter (production / staging / prototype / other, from the folder names) when the list has more than one.
- **Watched folders**: by default the folders of your Herdr spaces (or, when those are just home, where your
  terminals are working). Add or remove folders in the panel. Hover a repo and click `×` to hide it.
- Local status every 30 s while the Repo tab is on screen (hidden tabs don't poll; opening one catches up within 3 s),
  `git fetch` every 15 min or on ↻ (4 in parallel, 60 s timeout, never asks for credentials).
- **Pull all** (click twice to confirm; acts on the group shown; a click while a refresh runs is queued):
  fetch, then fast-forward (`git merge --ff-only @{upstream}`, no second fetch) on clean repos with an upstream. Repos with uncommitted changes,
  no upstream or a rebase/merge in progress, and repos an agent is working in, are skipped; agents working in a folder above are mentioned before you confirm. It never merges, rebases, stashes or resets.
- Settings: `~/.config/herdr-app/data/aio-repos.json` (also keeps the group and filter you picked).

## aio-accounts — Accounts tab

Several Claude Code accounts side by side. Each account is its own `CLAUDE_CONFIG_DIR` folder
(`~/.claude-accounts/<name>`) with its own login, sessions and history; the normal `~/.claude` is `default`.
Agents of different accounts run at the same time, each on its own plan limits.

- **Claude | Codex | Antigravity** at the top picks whose accounts are shown; **+ Account** and **+ Agent** act on it.
  A provider that is not installed shows its install command to copy.
- **+ Account**: type a name. For Claude: the folder is created and a tab opens with Claude in that account: type `/login`.
  With "reuse settings" on, the new account gets `settings.json` (statusLine, enabled plugins), user MCP servers,
  and links to `CLAUDE.md`, skills, agents, commands and plugins of the main account. Login and history are
  never copied. claude.ai connectors (Drive, Gmail, ...) belong to each account and are connected again there.
- Each account shows its email and organization, plan limits and which agents use it, named as in Herdr's
  sidebar (`space / tab`); click one to go to it. Herdr's own agent list can't show the account, so look here
  (or on the Usage tab, where agents of a non-default account carry its name).
- **+ Agent** on an account opens a new Claude tab with it; the header **+ Agent** uses the default account.
- Tabs opened this way are named after the session's topic: `<topic> · <account>`. A name you type yourself stays.
- Hover an account for *Make default*, *Rename* and *Remove* (removing only takes it off the list; the folder stays).
  The main account (`~/.claude`) can be renamed too, e.g. after its email; type `default` to get the old name back.
- **Codex** has the same buttons: each account is a `CODEX_HOME` folder (`~/.codex-accounts/<name>`,
  the normal `~/.codex` is `default`); Codex asks for the login when it opens. "Reuse" copies `config.toml` and links
  `AGENTS.md`, prompts, rules and your skills. Codex tabs keep the name `codex · <account>`.
- **Antigravity** keeps one login in the system keychain, so it has one card: login, agents, **+ Agent**, and **Connect**
  for its statusLine (a copy of the old settings is kept as `settings.json.before-aio`; another statusLine is never replaced).
- A running agent stays on its account: its history lives in that account's folder. To go on with a Claude conversation
  on another account, use **Move** in the Usage tab; it opens a copy there.
- List: `~/.config/herdr-app/data/aio-accounts.json`. Usage and the updater follow it.
- If several accounts belong to one organization, check its policy before using them for the same work.

## aio-clipboard — Clip tab

- A list of texts **you** save: nothing is added when you copy. Type or paste a text in the box and press
  **Save**, or **+ From clipboard** to save what you just copied.
- **Click** an entry to copy it. **Paste** (on hover) puts it straight into the terminal you were last in.
  **Pin** keeps it at the top and through *Clear*; **Edit** loads it into the box; `×` removes it. Search
  filters the list. Text only, up to 20,000 characters per entry; the same text is not saved twice.
- The list is kept in Herdr's shared mod state (`aio.clip`), which Herdr saves on disk, so don't keep secrets there.

## Updating AIO

From AIO itself: when the `aio-update` card shows `AIO … → …` (checked once a day), click it and choose
**Update AIO**. By hand:

```sh
cd herdr-aio && git pull
for m in aio-update aio-usage aio-repos aio-accounts aio-clipboard aio-tabs; do cp -R "mods/$m/." ~/.config/herdr-app/mods/$m/; done
chmod +x ~/.config/herdr-app/mods/aio-*/*.sh
```

Herdr reloads a mod when its files change. Your settings in `~/.config/herdr-app/data/aio-*` are kept.

## Files AIO keeps

| File | What |
|---|---|
| `~/.config/herdr-app/data/aio-repos.json` | watched folders, hidden repos, scan depth |
| `~/.config/herdr-app/data/aio-accounts.json` | Claude and Codex accounts, default accounts, "reuse settings" |
| `~/.config/herdr-app/data/aio-update.log` | log of the last update run |
| `~/.config/herdr-app/data/aio-self.json`, `aio-self/` | AIO update check: last result and a private clone of this repo |
| `~/.claude*/statusline-cache/` | the last statusLine snapshot of each session (plan limits, context, cost); untouched for 14 days ⇒ removed. `_live.json` = the account's plan limits read from Anthropic (see below) |
| `~/.claude-accounts/<name>/`, `~/.codex-accounts/<name>/` | the folder of each extra account |
| `~/.gemini/antigravity-cli/statusline-cache/` | the last statusLine snapshot of each `agy`; untouched for 14 days ⇒ removed |

## What AIO touches

- Runs programs: `claude`, `codex`, `agy`, `git`, `herdr-core`, `lsof`, `ps`.
- Reads the clipboard only when you press *+ From clipboard*, and writes it when you copy or paste an entry.
- Network: registry.npmjs.org (latest versions), Antigravity's release server (latest version, when `agy` is installed), your git remotes (`git fetch` / `pull`) and api.anthropic.com
  (plan limits, at most every 3 min per account: the same numbers as Claude Code's `/usage`, so an idle account is not
  shown with days-old numbers). For that `live-limits.sh` reads each account's OAuth access token from the macOS Keychain
  (`Claude Code-credentials[-<hash>]`, as Claude Code stores it) and sends it only there. It never refreshes the token:
  an account whose token expired (no Claude Code running on it) keeps its statusLine numbers, marked "as of …".
- Reads Claude Code's internal files (`~/.claude/sessions`, transcripts in `~/.claude/projects`, `~/.claude.json`)
  and Codex session files (`~/.codex*/sessions`) and, for the email and plan, `auth.json` (its tokens are never shown or sent). These are not public formats and may change.
- Writes its own files: `~/.config/herdr-app/data/aio-*`, the `statusline-cache/` folders, and the account folders you
  create. Outside those, only when you ask: **Move** adds a copy of the conversation to the other account's `projects/`
  folder, **Connect** adds the statusLine to Antigravity's `settings.json`, and an update replaces the CLI or AIO's mods. MCP names are shown, never their commands or URLs.

## Tested with

macOS, Herdr app 0.1.20 with herdr-core 0.1.23, Claude Code 2.1.337, Codex CLI 0.174.0.

## Known limitations

- AIO reads internal files of Claude Code and Codex. A new version may change them; a panel then shows less
  (an empty list, missing numbers) until AIO is updated.
- Codex has no idle state in Herdr: AIO waits until its session file is quiet for 60 s before a restart.
  Codex usage was checked against sample session files; plan limits appear after its first reply.
- Costs are estimates at API list price (Claude only). Tokens count from the start of a session; the cost from
  the statusLine counts since the agent was opened or the last `/clear`.
- Only agents running inside Herdr are restarted automatically; others are listed.
- MCP servers and plugins are shown, not switched on or off.
- Antigravity support follows its documentation and was tested with a stand-in, not yet with a signed-in `agy`. The
  Antigravity editor (the desktop app) is not covered.
- Linux should mostly work but is untested (the scripts use macOS `stat -f`, `ps -o etime`, `lsof`).

## Troubleshooting

- **A panel is empty or shows an error**: `herdr-app check ~/.config/herdr-app/mods/<mod>` and `herdr-app status`.
- **"jq is not installed"**: `brew install jq`.
- **Codex not detected**: AIO looks in `PATH`, Homebrew, nvm, volta, fnm and bun folders.
- **Plan limits empty or old** (Claude): the account's login token has expired, so they can't be read from Anthropic; open
  an agent on that account and send a message. If they stay empty, check the statusLine (step 4). Codex: they show after
  its first reply. Antigravity: press **Connect** in the Accounts tab.
- **An update run seems stuck**: it waits for busy agents; see `~/.config/herdr-app/data/aio-update.log`.

## Uninstall

```sh
rm -rf ~/.config/herdr-app/mods/aio-* ~/.config/herdr-app/data/aio-*
herdr-app do layout.switch '{"name":"main"}'
```

and remove the `statusLine` entry from `~/.claude/settings.json` (and `~/.gemini/antigravity-cli/settings.json`). Account folders in `~/.claude-accounts/` and `~/.codex-accounts/` are kept.

## Tests

`bash tests/run.sh` checks the rules behind the mods (needs `jq`, `git`, `node`; works in a temp folder).

## License

MIT, see [LICENSE](LICENSE).
