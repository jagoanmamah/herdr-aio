# AIO — agent tools for Herdr

AIO is a set of Herdr mods for people who run many coding agents: **Claude Code** and **Codex CLI**.

| Mod | What it does |
|---|---|
| `aio-update` | Sidebar card + dialog: checks Claude Code and Codex versions, updates them, and restarts every agent in Herdr back into its own session (`claude --resume <id>`, `codex resume <id>`). Busy agents are waited for. |
| `aio-usage` | Right panel "Usage": plan limits (Claude and Codex), context fill and tokens per agent, cost estimate for Claude, MCP servers and plugins. |
| `aio-repos` | Right panel "Repo": every git repository under the watched folders, with a safe "pull all". |
| `aio-tabs` | The Usage / Repo tab strip of the right panel. |

Codex notes: Herdr reports no busy/idle state for Codex, so a Codex agent counts as idle once its session file
has been quiet for 60 s. Codex usage is read from its session file (`~/.codex/sessions/**/rollout-*.jsonl`);
Codex has no cost estimate (no price table). Antigravity has no official terminal CLI, so it is not supported.

# Claude Code Update — a Herdr mod

Update Claude Code and restart **all** your Claude agents in [Herdr](https://herdr.dev) with one click,
each one resuming its own session (`claude --resume <id>`, original flags kept).

![preview](preview.png)

- Sidebar card with the installed version; it lights up when an update is out, and a toast offers it.
- The dialog lists every Claude agent in Herdr (plus the ones in other terminals, for a manual restart).
- **Update & restart all**: `claude update`, then for each agent: wait until idle → `/exit` → resume.
  Working agents are never interrupted. Runs in the background; the dialog can be closed.
- English / Bahasa Indonesia.

## Install

Ask the agent in your Herdr: *"add the herdr mod from https://github.com/&lt;owner&gt;/aio"*.
It follows [RECIPE.md](RECIPE.md). Or by hand:

```sh
cp -R mods/aio-update ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/aio-update
herdr-app do layout.clone '{"name":"main","as":"main-claude"}'
# then add this block to the sidebar column of layouts/main-claude.json, before "sidebar-footer":
#   { "id": "aio-update", "type": "block", "size": { "px": 38 }, "content": { "mod": "aio-update" } }
```

Without the layout block it still works from the command palette:
**Claude Code: check for update & restart all agents**.

Requirements: `bash`, `curl`, `jq` (`brew install jq`), Claude Code, Herdr.

## What it touches

It runs programs (`claude update`, `herdr-core`), reaches the network (registry.npmjs.org, to read the
latest version), and reads `~/.claude/sessions/` (Claude Code's internal session files, which may change
in future versions). Log: `~/.config/herdr-app/data/aio-update.log`.

## Second mod: Claude usage panel (`mods/aio-usage`)

A right-hand column listing every Claude agent with its context fill (official % and tokens),
total tokens of the session (main + sub-agents), estimated cost at API list price, plus the account's
5-hour and weekly plan limits. Click an agent to open it.

- Needs a Claude Code `statusLine` in `~/.claude/settings.json` for plan limits and official context/cost:
  `"statusLine": { "type": "command", "command": "bash ~/.config/herdr-app/mods/aio-usage/statusline.sh", "refreshInterval": 60 }`
  (it also prints `ctx 28% · $12.40 · 5h 23% · 7d 41%` under each prompt). Without it the panel falls back to
  the session transcripts (tokens and an estimated cost; no plan limits).
- Layout block: `{ "id": "aio-usage", "type": "block", "size": { "px": 290 }, "min": 220, "max": 480, "content": { "mod": "aio-usage" } }`
  as the last child of the layout root. Toggle it from the palette: "Claude usage: show / hide panel".
- MCP servers: an "MCP servers" card lists, per folder of the running Claude sessions, the servers from `claude mcp list` grouped as active / failed / needs login / disabled (only names, never commands or URLs). The check takes several seconds, so it runs every 5 minutes or on ↻.
- Plugins: a "Plugins" card from `claude plugin list --json` (installed plugins with version, built-in ones folded), refreshed every minute. Display only.
- `rate_limits` is only sent for claude.ai subscription plans; the docs name Pro, Max and Ultra (Team works too).

## License

MIT — see [LICENSE](LICENSE).

## aio-repos (Repo tab in the right column)

Every git repository under the watched folders in one list: branch, uncommitted files (●), untracked files (+),
commits not pushed (↑) and commits to pull (↓), plus rebase/merge/detached markers. Click a repo to open a tab there.

- **Watched folders**: by default the folders of your Herdr spaces (or, when those are just home, where your
  terminals are working). Add or remove folders in the panel; saved to `~/.config/herdr-app/data/aio-repos.json`
  together with hidden repos and the scan depth (default 5). Nothing is hard-coded.
- **Refresh**: local status every 30 s, `git fetch` every 15 min or on ↻ (4 in parallel, 60 s timeout each,
  never prompts for credentials). A failed fetch is shown on that repo only.
- **Pull all**: fetch, then `git pull --ff-only` on clean repos with an upstream. Repos with uncommitted changes,
  no upstream or a rebase/merge in progress are skipped. It never merges, rebases, stashes or resets.
- `aio-tabs` is the small header mod that draws the Usage | Repo tabs (props: `stack`, `tabs`).

Layout: the right column is a stack:
`{"id":"aio-right","type":"stack","header":{"content":{"mod":"aio-tabs","props":{"stack":"aio-right","tabs":[{"id":"aio-usage","label":"Usage"},{"id":"aio-repos","label":"Repo"}]}},"height":36,"position":"top"},"active":"aio-usage","size":{"px":290},"children":[{"id":"aio-usage","type":"block","content":{"mod":"aio-usage"}},{"id":"aio-repos","type":"block","content":{"mod":"aio-repos"}}]}`

## aio-accounts (Akun tab)

Several Claude Code accounts side by side. Each account is its own `CLAUDE_CONFIG_DIR` folder
(`~/.claude-accounts/<name>`) with its own login, sessions and history; the normal `~/.claude` is "default".

- **+ Account**: type a name; the folder is created and a tab opens with Claude in that account so you can `/login`.
  With "reuse settings" on, it gets `settings.json` (statusLine, enabled plugins), user MCP servers, and links to
  `CLAUDE.md`, skills, agents, commands and plugins of the main account. Login and history are never copied.
- Each account shows its email/org, plan limits (5h / weekly) and how many agents use it.
- **+ Agent** opens a new Claude tab with that account (header button: the default account).
- Make default, rename, remove (removing only takes it off the list; the folder stays).
- The list lives in `~/.config/herdr-app/data/aio-accounts.json`, per user.
- The other AIO mods follow accounts: Usage shows plan limits per account and the account of each agent;
  the updater resumes each agent with the same `CLAUDE_CONFIG_DIR`, where its history lives.
