# herdr-telescope 🔭

A quick "go to" picker for [Herdr](https://herdr.dev), in the spirit of Neovim's
Herdr Telescope. Search your spaces, tabs and panes, preview the selected terminal in
colour, then press Enter to jump there.

![Herdr Telescope in Herdr](preview.png)

## Install

```sh
./install.sh --bind
```

That copies the mod into `~/.config/herdr-app/mods/herdr-telescope`, saves a timestamped
backup of `keys.json`, and points both `cmd-p` (macOS) and `ctrl-shift-k` (Linux and
Windows) at Herdr Telescope, replacing the old picker binding.

Prefer no key change? Run `./install.sh` and open **Herdr Telescope: go to…** from Herdr's
command palette. `HERDR_APP_HOME` can point the installer at another Herdr home.

After editing the mod, run `./install.sh` again to reload it.

## Use

Type to filter. Words are matched in order, so `api claude` finds Claude in the
`api` space. Only panes can be selected; spaces and tabs are headings.

| Key | What it does |
|---|---|
| type | filter spaces, tabs and panes |
| `↑` `↓` or `ctrl-n`/`ctrl-p` | move between matching panes |
| `Enter` or click | go to that pane |
| `ctrl-d` | close that pane |
| `Esc` or the open key again | leave |

The tree shows each space's colour, branch and status, and each pane's program icon,
folder and agent state (`spinner` = working, `●` = needs you, `○` = idle). The preview
on the right is a fresh snapshot of the selected terminal, with real colours and the
current cursor. Open it again to close it.

## Good to know

- The preview is read-only: it never types into or resizes a terminal.
- This mod runs `hc` and `perl` to read terminal screens, and app commands to jump
  between panes. No network requests, and no files read outside Herdr.
- The mod is shared in Herdr's format: `mods/herdr-telescope/`, `keys.json`, `RECIPE.md`
  and `preview.png` in this repo.
- `npm test` runs the terminal-emulator tests.
