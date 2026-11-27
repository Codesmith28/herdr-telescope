# herdr-telescope

A Neovim-telescope style "go to" for [herdr-app](https://herdr.dev). It replaces the
`cmd-p` picker with a tree of every **space → tab → pane** on the left and a **live
preview** of whatever is selected on the right.

```
┌ ❯ claude              4 / 38 ┐┌ Preview  activity-utils › tab 1 › Claude Code ┐
└──────────────────────────────┘│ ○ Claude Code  ~/work/activity-utils  ⎇ main  │
┌ Panes  4 matching ───────────┐│  - Over 3 days of logs there are 0 hits for … │
│ ▌A activity-utils  ⎇ main    ││  Decision for you                             │
│    tab 1  1 pane             ││  ❯                                            │
│    └─ ✦ Claude Code  ~/work… ││  [user@host] Context: 13% | Model: …          │
│ ▌K knox  ⎇ master            ││                                               │
└──────────────────────────────┘└───────────────────────────────────────────────┘
  ↑↓ move   ⏎ go   ^d close pane   esc leave
```

This repo follows Herdr's shared-mod layout: the mod is in `mods/telescope/`, with
`keys.json`, `RECIPE.md` and `preview.png` at the root. The repo topic is `herdr-mod`.

## Install

```sh
./install.sh --bind     # copy into ~/.config/herdr-app/mods/telescope and replace the go-to key
./install.sh            # copy only (open it from the command palette: "Telescope: go to…")
```

`--bind` backs up `keys.json` to `keys.json.bak-telescope-<time>` and binds both
`cmd-p` (macOS) and `ctrl-shift-k` (Linux/Windows) to `mod.open:telescope`, replacing
the existing picker binding. To undo, restore the backup. `HERDR_APP_HOME` selects
another herdr-app home.

Hot reload is on: after editing `mods/telescope/main.js`, run `./install.sh` again.

## Use

The whole tree is always shown, but only **panes** can be selected: spaces and tabs
are headings the cursor hops over. Enter (or a click on a pane) always lands on a pane.

| Key | Does |
|---|---|
| type | filter. Space-separated words must all match; matching is substring, falling back to in-order letters (`clde` finds `claude`) within one field |
| `↑` `↓` / `ctrl-n` `ctrl-p` / `ctrl-j` `ctrl-k` | move between panes |
| `Enter` or click | go to the pane and focus it |
| `ctrl-d` | close the selected pane |
| `esc`, or the open key again | leave |

What is searched: space name, branch, machine; tab name; pane name, program, title,
folder, branch, and the agent app (so `claude` finds Claude Code panes even when
they're sitting at a shell prompt). A pane also matches on its tab's and space's text,
so `api vim` finds the vim pane inside the `api` space. The headings above a match stay
visible, dimmed, so the tree keeps its shape.

What the tree shows: spaces as heading cards in their sidebar colour (with branch,
machine and pane count); tabs as quiet headings; panes with their program's icon,
name, folder and branch. A spinner means working, `●` blocked or done ("needs you" /
"finished"), `○` idle. The `current` chip marks the pane you're in. Colours follow
the active theme.

Preview: the selected pane's terminal, **in colour**, refreshed every second. It shows
the bottom of the screen (the last rows that fit; wider lines are cut at the right edge),
with the real colours (16, 256 and truecolor, using your theme's ANSI palette), bold, dim,
italic, underline, strikethrough, inverse and backgrounds. The focused pane shows its
cursor. Remote machines work (`machine/tN` addresses).

How: `hc attach --observe` is the core's read-only viewer: it never types and never resizes
the terminal, and it starts with a full paint of the current screen as VT escape
sequences. `mods/telescope/vt.js` is a small terminal emulator that replays that stream into
cells, and `main.js` draws them with Herdr's palette and fonts. A snapshot takes about
0.07 s (the read stops as soon as the paint goes quiet), and every pane is snapshotted in
the background as soon as Telescope opens, nearest to the selection first, so moving
around shows a ready-made colour preview with no wait. The selected pane refreshes every
second and the others every five. Plain text from `hc read` is only a fallback, used if
the observe stream isn't available (no `perl`, or an old core).

## Fonts

Fonts and sizes are read from Herdr's own settings (`settings()`), every render, so
changing them in Settings > Look updates an open Telescope too.

| Herdr setting | Used for |
|---|---|
| `ui_font_family` | all interface text: prompt, tree, headers, hints |
| `ui_font_size` | scales interface text and the row heights with it (13 = 1x) |
| `font_family` | the terminal preview |
| `font_size` | the preview's text size |
| `font_weight`, `font_weight_bold` | the preview's normal and bold weights |
| `terminal_line_height` | the preview's line spacing |
| `zoom` | already applied by Herdr to everything a mod draws |

Not applicable: `font_ligatures` and `terminal_cell_width`, which mods have no way to set
on text.

## Notes

- It is a mod with an overlay (`mod.json`: a centred dialog, 82% wide and 85% tall).
- It only touches panes while open, and only to read them; nothing runs in the background
  once the overlay closes.
- Mods are trusted code. This one runs `hc get`, `hc read` and `perl` (to start and stop
  `hc attach --observe`), plus `run(...)` app commands. It reads no files outside herdr-app
  and makes no network requests.
- The preview is not a live terminal: it's a snapshot, refreshed every second, so
  nothing in it is clickable or typeable (which is also why it can't disturb a pane).
- `npm test` (or `node test/vt.test.mjs`) runs the emulator's unit tests.
- Developing: `herdr-app check ~/.config/herdr-app/mods/telescope` then
  `herdr-app status`. After a hot reload the first `herdr-app do mod.open` toggles
  the stale overlay shut; run it twice.
