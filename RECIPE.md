# Herdr Telescope

A go-to overlay for Herdr that turns the whole window into a fuzzy finder: a prompt and
a tree of every space, tab and pane on the left, and a colour preview of the selected
pane's terminal on the right. Opening it with the go-to key replaces the old picker;
Enter lands on the chosen pane and the overlay disappears.

![Herdr Telescope](preview.png)

## What you see

A centred dialog fills 82% of the window's width and 85% of its height, with 14 px padding
and 10 px between its two columns. The dialog background is the theme's `popover` colour;
all text, borders and chips come from `theme()`, so it follows light and dark themes.

- **Left column, about 42% of the dialog (minimum 320 px).** A 36 px prompt has an accent
  `❯`, the placeholder "Search panes by space, tab, program, folder, branch…", and, while
  filtering, a `hits / total` count at the right. Below it a "Panes" header shows the
  number of panes or "matching". A scrollable tree fills the rest.
- **Space rows** are 30 px cards with 7 px rounded corners on `surface`. An 18 px coloured
  square with the space's initial uses its sidebar colour; next come the name in semibold,
  a `⎇ branch` chip, an `@ machine` chip, a `N panes` count and a status glyph. Spaces are
  separated by 10 px.
- **Tab rows** are quiet 26 px headings: tree guide lines in 1 px `dim` with `├`/`└`
  elbows, the tab name (`tab 1` when unnamed), a pane count, and `zoomed` / `settled`
  chips when relevant.
- **Pane rows** are 26 px and selectable: the same tree guides, a 14 px program icon from
  Herdr's program table (or `›` / `▦`), the pane name, an accent `current` chip for the
  pane you are in, its dimmed title/folder, a `⎇ branch` chip, an optional "needs you" or
  "finished" tag, and a status glyph. The selected row has a `selected` background and a
  2 px accent bar on its left; hovering any row uses `hover`. When a filter is on, rows
  that only keep a heading visible are dimmed.
- **Right column, the rest of the width.** A "Preview" header shows
  `space › tab › pane`. One card draws a 26 px header (status glyph, pane name, dimmed
  folder/branch, and `focused` in accent when that pane has the keyboard) above the
  bottom rows of that pane's terminal, in real ANSI colour with bold, dim, italic,
  underline, strike, inverse and backgrounds; the focused pane's cursor is inverted.
  A mod-only pane says `mod pane · <mod>` and an empty screen says `(empty screen)`, both
  dimmed.
- **Bottom hint bar:** `↑↓ move`, `⏎ go`, `^d close pane`, `esc leave`.

Interface sizes scale with `ui_font_size` (13 = 1x); the preview's line height follows
`font_size` and `terminal_line_height`.

## How it behaves

Opened with `mod.open:herdr-telescope` — bound to `cmd-p` on macOS and `ctrl-shift-k` elsewhere —
or from the command-palette entry "Herdr Telescope: go to…". Opening it again closes it.

- **Typing filters.** Words separated by spaces must all match. A word matches as a
  substring, or, if it is at least three letters, as letters in order inside one field
  (`clde` finds `claude`). Search fields are space name, branch and machine; tab name;
  and pane name, program, title, folder, branch, app and mod. A pane also inherits its
  tab's and space's text, so `api vim` finds the vim pane in the `api` space. Headings
  above a matching pane stay visible but dim, keeping the tree's shape. With a filter,
  the best non-dimmed pane is selected automatically.
- **`↑` / `↓` (also `ctrl-n`/`ctrl-p`, `ctrl-j`/`ctrl-k`)** move only between panes,
  skipping headings and wrapping at the ends; the row and its headings are scrolled into
  view together. **`Enter` or a click on a pane** closes the overlay, selects the pane's
  tab (`tab.select`) and focuses the pane (`pane.focus`). **`ctrl-d`** closes the selected
  pane with `pane.close` after dismissing. **`Esc`** dismisses. Hovering a row changes its
  background; hovers do not select or move anything.
- **Statuses.** `working` is a braille spinner animated natively with `.frames(..., 90)`;
  `blocked` and `done` are `●` in the theme's status colour, with pane tags "needs you"
  and "finished"; `idle` is `○`; no status is `·`. They appear on spaces, tabs, panes and
  the preview header, and take their colours from the theme.
- **Preview freshness.** Every pane is snapshotted in the background when the overlay
  opens, nearest panes first, three at a time; the selected pane refreshes about every
  second and the others about every five seconds, pausing while the window is hidden.
  Moving the selection normally shows a ready-made preview. Remote terminals
  (`machine/tN`) work but start slower.
- **Read-only.** `hc attach --observe` never types or resizes a terminal. The preview is
  a snapshot: nothing in it is clickable, typeable or scrollable, and closing the overlay
  stops its refresh work.

## Built from

- **No layout.** This is a mod only: `mods/herdr-telescope/mod.json` has `"place": "none"`,
  title "Herdr Telescope", an overlay `{ "kind": "dialog", "width": 0.82, "height": 0.85 }`,
  and a palette entry "Herdr Telescope: go to…" running `mod.open` with
  `args: { "name": "herdr-telescope" }`. It uses no shipped mods and has no layout blocks,
  pane props, art files or bundled fonts; program icons come from Herdr's own program
  table through `p.program.icon`/`tint`, drawn with `svg()` or `image()`.
- **`keys.json` at the repo root** adds two global keys for merging into a person's
  keys: `cmd-p` and `ctrl-shift-k`, both `mod.open:herdr-telescope`. `install.sh --bind` backs
  up the person's keys.json first and replaces the old picker binding.
- **`mods/herdr-telescope/main.js`** default-exports a `View`. It imports `View`, `div`, `svg`,
  `image` from `gpui-kit`; `v_flex`, `h_flex`, `InputState`, `Input`, `ScrollHandle` from
  `gpui-base`; `Screen` and style flags from `./vt.js`; and from `herdr`: `spaces`,
  `panes`, `focused`, `terminals`, `settings`, `theme`, `shared`, `home`, `props`,
  `checking`, `window` (as `appWindow`), `run`, `exec`, `hc`, `closeOverlay`. It reads
  fonts and sizes from `settings()` on every model pass, space colours from
  `shared("space.colors")`, and shortens paths under `home()`. `buildTree()` folds
  `spaces()` and `panes()` into searchable nodes; `model()` applies the filter and tree
  guides; `render()` draws the prompt, tree and preview. Native `.frames()` animates the
  spinner; `cx.timer` (every 1000 ms) refreshes data only, with `checking()` guarding
  setup. Sizes from `on_size_change` are divided by `settings().zoom`. Commands used:
  `mod.open` (to show it), `tab.select`, `pane.focus`, `pane.close`. Programs used:
  `hc get --json` for terminal dimensions, `hc read --json` as a plain-text fallback,
  `hc attach --observe` through a `perl -e` wrapper that stops after the first paint
  goes quiet (8 s timeout).
- **`mods/herdr-telescope/vt.js`** is a small VT parser/emulator: a grid of styled cells with
  `Screen.write()`, cursor moves, erase/insert/delete, scroll regions, the alternate
  screen, combining and double-width characters, 16/256/truecolour SGR, and style flags.
  `lineRuns(y, cursorX)` supplies styled runs for drawing. Mouse, images and keyboard
  protocols are parsed and ignored.
- **`test/vt.test.mjs`** and `package.json` run the emulator's unit tests with
  `node test/vt.test.mjs`. `install.sh` copies `mods/herdr-telescope/*.js` and `mod.json`
  into the app home and runs `herdr-app check`.

## Watch out

- `hc attach --observe` never ends by itself. The perl wrapper reads until the first
  paint is quiet, then kills the viewer; timeouts are 0.04 s idle / 0.8 s cap locally
  and 0.4 s / 3 s over a machine link. Without `perl` or with an old core the preview
  falls back to plain `hc read` text, with no colours.
- The preview shows only the **bottom of the current screen**, cut at the right edge;
  it is not scrollback and not a live terminal. Kitty images and sixel are ignored.
  A pane that is just a mod has no terminal screen at all.
- Only panes are selectable. `defaultKey` starts at the focused pane, then the active
  pane, then the first; while filtering it starts at the first hit. Moving by one pane
  wraps rather than stopping at the ends.
- `init()` runs during `herdr-app check`. Return before creating timers or fetching
  snapshots when `checking()` is true, or the checker reports stranded tasks. Never
  keep a `cx` across callbacks, and use `cx.timer`, not `setTimeout`.
- `on_size_change` reports window pixels after Herdr's zoom: divide by
  `settings().zoom`. The prompt, tree and hints scale with `ui_font_size`; the preview's
  line height is `max(10, round(font_size * 1.4 * terminal_line_height))`.
- Space colours are the sidebar's `shared("space.colors")`: a hex value, a theme colour
  name or one of the six ANSI fallback marks. Missing values fall back to `accent`.
- Share the mod as a folder called `mods/herdr-telescope`, not a bare `telescope/` folder:
  Herdr's mod format expects `mods/<name>/`. Running `herdr-app check` inside a source
  folder creates `gpui-kit.d.ts` and `jsconfig.json` there; those are generated and
  should not be committed.
- The keys file is a merge, not a replacement: keep the person's other bindings and
  back up the file before changing the go-to key. Both platform keys are bound so the
  mod behaves the same on macOS, Linux and Windows.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/herdr-telescope` passes with no errors or stranded
  timer warnings, and `herdr-app status` reports no file or mod errors.
- `npm test` prints `all passed` for the VT emulator.
- `./install.sh --bind` copies `main.js`, `vt.js` and `mod.json` into the app home,
  writes a timestamped `keys.json.bak-herdr-telescope-*`, and leaves both `cmd-p` and
  `ctrl-shift-k` bound to `mod.open:herdr-telescope`.
- `herdr-app do mod.open --name herdr-telescope` shows an overlay with the search field and
  tree on the left and a "Preview" card on the right; `herdr-app shot preview.png`
  captures that frame at the window's pixel size.
- Typing narrows the tree while keeping matching headings visible, arrow keys move only
  between panes, and Enter closes the overlay and focuses the chosen pane.
- A coloured terminal pane appears in the preview within a second of selection, and a
  status-bearing pane shows its spinner, dot and "needs you"/"finished" tag.
