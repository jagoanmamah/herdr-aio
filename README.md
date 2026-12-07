# AIO — agent tools for Herdr

AIO is a set of [Herdr](https://herdr.dev) mods for people who run many coding agents at once:
**Claude Code** and **Codex CLI**. English / Bahasa Indonesia.

| Mod | Where | What it does |
|---|---|---|
| `aio-update` | sidebar card + dialog | Checks Claude Code and Codex versions, updates them, and restarts every agent in Herdr back into its own session. |
| `aio-usage` | right panel, **Usage** tab | Plan limits, context fill, tokens and cost per agent, MCP servers, plugins. |
| `aio-repos` | right panel, **Repo** tab | Git status of every repository under the watched folders, with a safe "pull all". |
| `aio-accounts` | right panel, **Accounts** tab | Several Claude accounts side by side: login, limits, new agent per account. |
| `aio-tabs` | right panel header | The tab strip of the right panel. |

![preview](preview.png)

## Requirements

- macOS, [Herdr](https://herdr.dev) (the app and `herdr-core`)
- `bash`, `curl`, `jq` (`brew install jq`), `git`
- Claude Code; Codex CLI is optional (used when installed)

## Install

The easy way: ask the agent in your Herdr *"install the herdr mods from https://github.com/jagoanmamah/herdr-aio,
following its README"*. [RECIPE.md](RECIPE.md) describes every mod in detail for agents that install or rebuild them.
By hand:

**1. Copy and check the mods**

```sh
git clone https://github.com/jagoanmamah/herdr-aio && cd herdr-aio
for m in aio-update aio-usage aio-repos aio-accounts aio-tabs; do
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
      { "id": "aio-accounts", "label": "Accounts" }
    ] } },
    "height": 36, "position": "top"
  },
  "children": [
    { "id": "aio-usage", "type": "block", "content": { "mod": "aio-usage" } },
    { "id": "aio-repos", "type": "block", "content": { "mod": "aio-repos" } },
    { "id": "aio-accounts", "type": "block", "content": { "mod": "aio-accounts" } }
  ]
}
```

Drop any tab you don't want (from both `tabs` and `children`). `herdr-app status` shows layout errors.

**4. Claude Code statusLine** (for plan limits, exact context and cost). In `~/.claude/settings.json`:

```json
"statusLine": { "type": "command", "command": "bash ~/.config/herdr-app/mods/aio-usage/statusline.sh", "refreshInterval": 60 }
```

It also prints a short line under the prompt: `ctx 28% · $12.40 · 5h 23% · 7d 41%`.

Every mod is also in the command palette (type *AIO*).

## aio-update — update & resume

- The sidebar card shows the installed versions (`Claude 2.1.x · Codex 0.x`) and lights up when an update is out
  or agents still run an old version; a toast offers it. Click it for the dialog.
- **Update & restart all**: `claude update` / `codex update` when needed, then for each agent:
  wait until idle → `/exit` (Codex: `/quit`) → resume the same session:
  `claude --resume <id>` with its original flags, `codex resume <id>` (or `--last` in the same folder).
  Working agents are never interrupted. It runs in the background; the dialog can be closed.
- Agents of another Claude account are resumed with the same `CLAUDE_CONFIG_DIR`.
- Agents outside Herdr are listed for a manual restart.
- Herdr reports no busy/idle state for Codex, so a Codex agent counts as idle once its session file has been
  quiet for 60 s.
- `CLAUDE_UPDATE_CHANNEL=stable` compares with the npm `stable` tag instead of `latest`.
- Log: `~/.config/herdr-app/data/aio-update.log`.

## aio-usage — Usage tab

- **Plan limits**: 5-hour and weekly use with reset time, per Claude account and for Codex.
  Green below 60%, yellow from 60%, red from 85%.
- **Per agent**: context fill (`% · tokens / window`), total tokens of the session (including sub-agents),
  estimated cost. Click an agent to focus it.
- Cost is an estimate at API list price, not a bill; Codex shows tokens only (no price table).
- **MCP servers**: health per folder (active, failed, needs login, disabled), checked every 5 minutes. Display only.
- **Plugins**: installed and built-in plugins with their state, refreshed every minute. Display only.
- Refresh: agents every 15 s while the window is visible. Plan limits change only when an agent gets a reply.

## aio-repos — Repo tab

- Every git repository under the watched folders: branch, uncommitted files (`~`), untracked files (`+`),
  commits not pushed (`↑`), commits to pull (`↓`), rebase/merge/detached markers. Click a repo to open a tab there.
- **Watched folders**: by default the folders of your Herdr spaces (or, when those are just home, where your
  terminals are working). Add or remove folders in the panel. Hover a repo and click `×` to hide it.
- Local status every 30 s, `git fetch` every 15 min or on ↻ (4 in parallel, 60 s timeout, never asks for credentials).
- **Pull all**: fetch, then `git pull --ff-only` on clean repos with an upstream. Repos with uncommitted changes,
  no upstream or a rebase/merge in progress are skipped. It never merges, rebases, stashes or resets.
- Settings: `~/.config/herdr-app/data/aio-repos.json`.

## aio-accounts — Accounts tab

Several Claude Code accounts side by side. Each account is its own `CLAUDE_CONFIG_DIR` folder
(`~/.claude-accounts/<name>`) with its own login, sessions and history; the normal `~/.claude` is `default`.
Agents of different accounts run at the same time, each on its own plan limits.

- **+ Account**: type a name; the folder is created and a tab opens with Claude in that account: type `/login`.
  With "reuse settings" on, the new account gets `settings.json` (statusLine, enabled plugins), user MCP servers,
  and links to `CLAUDE.md`, skills, agents, commands and plugins of the main account. Login and history are
  never copied. claude.ai connectors (Drive, Gmail, ...) belong to each account and are connected again there.
- Each account shows its email and organization, plan limits and how many agents use it.
- **+ Agent** on an account opens a new Claude tab with it; the header **+ Agent** uses the default account.
- Hover an account for *Make default*, *Rename* and *Remove* (removing only takes it off the list; the folder stays).
- A running agent stays on its account: its history lives in that account's folder.
- List: `~/.config/herdr-app/data/aio-accounts.json`. Usage and the updater follow it.
- If several accounts belong to one organization, check its policy before using them for the same work.

## What AIO touches

- Runs programs: `claude`, `codex`, `git`, `herdr-core`, `lsof`, `ps`.
- Network: registry.npmjs.org (latest versions) and your git remotes (`git fetch` / `pull`).
- Reads Claude Code's internal files (`~/.claude/sessions`, transcripts in `~/.claude/projects`, `~/.claude.json`)
  and Codex session files (`~/.codex/sessions`). These are not public formats and may change.
- Writes only its own files: `~/.config/herdr-app/data/aio-*`, `~/.claude*/statusline-cache/`, and the account
  folders you create. MCP names are shown, never their commands or URLs.

## Troubleshooting

- **A panel is empty or shows an error**: `herdr-app check ~/.config/herdr-app/mods/<mod>` and `herdr-app status`.
- **"jq is not installed"**: `brew install jq`.
- **Codex not detected**: AIO looks in `PATH`, Homebrew, nvm, volta, fnm and bun folders.
- **Plan limits empty**: the statusLine (step 4) is missing, or no agent has replied since it was added.
- **An update run seems stuck**: it waits for busy agents; see `~/.config/herdr-app/data/aio-update.log`.

## Uninstall

```sh
rm -rf ~/.config/herdr-app/mods/aio-* ~/.config/herdr-app/data/aio-*
herdr-app do layout.switch '{"name":"main"}'
```

and remove the `statusLine` entry from `~/.claude/settings.json`. Account folders in `~/.claude-accounts/` are kept.

## License

MIT, see [LICENSE](LICENSE).
