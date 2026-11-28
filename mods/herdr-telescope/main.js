// Herdr Telescope: a Neovim-telescope style "go to" for Herdr.
//
// Left:  the whole tree, space > tab > pane, with tree lines, program icons and live
//        agent status. Only panes can be selected; spaces and tabs are headings.
// Right: a live preview of the selected pane's terminal, in colour: the pane's screen is
//        read read-only with `hc attach --observe` and replayed through vt.js (a small
//        terminal emulator), then drawn with Herdr's own palette, font and weights.
//
// Keys: type to filter (headings above a match stay, dimmed) · ↑/↓ (or ctrl-n/ctrl-p,
//       ctrl-j/ctrl-k) move between panes · Enter go · ctrl-d close the pane · Esc leave.
// Open it with `mod.open:herdr-telescope` (bound to cmd-p in keys.json).

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { Screen, BOLD, DIM, ITALIC, UNDERLINE, INVERSE, INVISIBLE, STRIKE } from "./vt.js";
import { spaces, panes, focused, run, exec, hc, terminals, home, theme, settings, props, closeOverlay, checking, shared, window as appWindow } from "herdr";

// Sizes and fonts come from Herdr's own settings (see sync()), so they follow Settings >
// Look live. Interface text and row heights scale with `ui_font_size` (13 = 1x); the
// preview uses the terminal's font, size, weight and line height.
let U = 1; // interface scale
let UI_FAMILY = null; // `ui_font_family` (null: the mod default, which is the same font)
let TERM = { family: "JetBrains Mono", size: 12, weight: 400, bold: 700 }; // the terminal font
let ROW_H = 26; // a tab or pane row, px
let SPACE_H = 30; // a space heading, px
let INDENT = 18; // width of one tree level, px
let LINE_H = 17; // a preview text line, px
let HEAD_H = 28; // a panel header, px
let CARD_HEAD_H = 26; // a pane card's header, px
const fs = (n) => Math.round(n * U * 2) / 2; // an interface text size, scaled

function sync() {
  const s = settings();
  const num = (v, d, lo, hi) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const str = (v) => (typeof v === "string" && v ? v : null);
  U = num(s.ui_font_size, 13, 8, 32) / 13;
  UI_FAMILY = str(s.ui_font_family);
  TERM = { family: str(s.font_family) ?? "JetBrains Mono", size: num(s.font_size, 12, 6, 40), weight: num(s.font_weight, 400, 100, 900), bold: num(s.font_weight_bold, 700, 100, 900) };
  const px = (n) => Math.round(n * U);
  ROW_H = px(26);
  SPACE_H = px(30);
  INDENT = px(18);
  HEAD_H = px(28);
  CARD_HEAD_H = px(26);
  LINE_H = Math.max(10, Math.round(TERM.size * 1.4 * num(s.terminal_line_height, 1, 0.8, 2)));
}
// Space colours as the sidebar draws them (shared "space.colors": a theme colour name or #rrggbb).
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
function spaceColor(t, s) {
  const c = shared("space.colors")?.[s.id];
  if (!c) return t.accent;
  return c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
}
// A program's icon from the app's table: a one-colour glyph or a picture.
function programIcon(program, size, color) {
  if (!program?.icon) return null;
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(color) : image(program.icon).w(size).h(size).flex_none();
}
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const norm = (s) => String(s ?? "").toLowerCase();

function subsequence(needle, hay) {
  let i = 0;
  for (const ch of hay) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return i === needle.length;
}

function short(path) {
  if (!path) return "";
  const h = home();
  return h && path.startsWith(h) ? "~" + path.slice(h.length) : path;
}

// What a terminal printed, as lines: no escape codes, no trailing blanks, last n.
function tail(text, n) {
  const lines = String(text ?? "")
    .replace(/\r/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .split("\n")
    .map((l) => l.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").replace(/\t/g, "    ").replace(/\s+$/, ""));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.slice(-Math.max(1, n));
}

const tabName = (tab) => (tab.named ? tab.name : `tab ${tab.index}`);
const paneName = (p) => p.name ?? (p.terminal ? (p.program?.name ?? p.title) : (p.mod ?? p.title)) ?? "pane";
function paneDim(p, withBranch = true) {
  const parts = [];
  const cwd = short(p.cwd);
  if (p.terminal && p.title && norm(p.title) !== norm(paneName(p)) && p.title !== cwd) parts.push(p.title);
  if (cwd) parts.push(cwd);
  if (withBranch && p.branch) parts.push(`⎇ ${p.branch}`);
  return parts.join("  ");
}

// ---- terminal colours: the emulator's cells -> Herdr's palette ---------------

const toRgb = (c) => {
  const m = /^#([0-9a-f]{6})/i.exec(c ?? "");
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, k) => {
  const x = toRgb(a);
  const y = toRgb(b);
  return hex(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k);
};
const CUBE = [0, 95, 135, 175, 215, 255];
// 0..15 are the theme's ANSI colours (as in the real terminals); 16..255 the standard xterm cube and greys.
function paletteColor(t, i) {
  if (i < 16) return t[`ansi${i}`] ?? t.foreground;
  if (i < 232) {
    const k = i - 16;
    return hex(CUBE[Math.floor(k / 36)], CUBE[Math.floor(k / 6) % 6], CUBE[k % 6]);
  }
  const g = 8 + (i - 232) * 10;
  return hex(g, g, g);
}
const cellColor = (t, c) => (c === null ? null : typeof c === "number" ? paletteColor(t, c) : c);
// A run's final text and background colour (null: the terminal background).
function runColors(t, r) {
  let fg = cellColor(t, r.fg);
  let bg = cellColor(t, r.bg);
  if (r.fl & INVERSE) [fg, bg] = [bg ?? t.background, fg ?? t.foreground];
  fg = fg ?? t.foreground;
  if (r.fl & DIM) fg = mix(fg, bg ?? t.background, 0.5);
  if (r.fl & INVISIBLE) fg = bg ?? t.background;
  return { fg, bg };
}

// spaces > tabs > panes. Each node knows its own search text (`own`) and the
// text of everything above it (`all`), so "api vim" finds the vim pane inside
// the api space.
function buildTree() {
  const byTab = new Map();
  for (const p of panes()) {
    if (!byTab.has(p.tab)) byTab.set(p.tab, []);
    byTab.get(p.tab).push(p);
  }
  return spaces().map((s) => {
    const sOwn = [s.name, s.branch, s.machine].filter(Boolean).map(norm);
    const space = { kind: "space", key: `space:${s.id}`, s, status: s.status, all: sOwn };
    space.children = s.tabs.map((tab) => {
      const tOwn = [tab.name, tabName(tab)].map(norm);
      const node = { kind: "tab", key: `tab:${tab.id}`, s, tab, status: tab.status, all: [...sOwn, ...tOwn] };
      node.children = (byTab.get(tab.id) ?? []).map((p) => ({
        kind: "pane",
        key: `pane:${p.pane}`,
        s,
        tab,
        p,
        status: p.status,
        children: [],
        all: [...node.all, ...[paneName(p), p.title, p.cwd, p.branch, p.app, p.mod].filter(Boolean).map(norm)],
      }));
      return node;
    });
    return space;
  });
}

export default class HerdrTelescope extends View {
  init(_props, cx) {
    this.filter = "";
    this.sel = null; // key of the selected node; survives re-renders and reordering
    this.screens = {}; // terminal address -> { at, raw, scr } (rich) or { at, text } (plain fallback)
    this.dims = {}; // terminal address -> { cols, rows, at }
    this.inflight = new Set();
    this.size = null;
    this.pvH = 520;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();

    this.input = InputState.new({ placeholder: "Search panes by space, tab, program, folder, branch…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      if (this.filter.trim()) this.sel = null; // best match first, like Telescope
      const m = this.model();
      this.reveal(m.rows, m.selIdx);
      this.pull(cx);
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.model().rows[this.model().selIdx]?.n, cx));
    this.input.focus();
    if (checking()) return; // a check renders once; don't leave refresh tasks stranded

    cx.timer.after(600, () => this.input.focus());

    const m = this.model();
    this.reveal(m.rows, m.selIdx);
    this.pull(cx);
    this.prefetch(cx);
    // Keep the previews alive while the picker is open: the selected pane every second,
    // the others every five.
    let tick = 0;
    cx.timer.every(1000, (cx) => {
      if (appWindow()?.visible === false) return;
      this.pull(cx);
      if (++tick % 5 === 0) this.prefetch(cx, 4000);
    });
  }

  dismiss() {
    closeOverlay(props().overlay);
  }

  // ---- data ---------------------------------------------------------------

  // Only panes are selectable. Filtering: the best match; else the pane you're in.
  defaultKey(rows) {
    const list = rows.filter((r) => r.n.kind === "pane");
    if (this.filter.trim()) return (list.find((r) => !r.dimmed) ?? list[0])?.n.key ?? null;
    const f = focused()?.pane;
    const want = f ? `pane:${f}` : null;
    return (list.find((r) => r.n.key === want) ?? list.find((r) => r.n.s.active && r.n.tab.active) ?? list[0])?.n.key ?? null;
  }

  // The visible rows (filtered, with their tree guides) and the selected pane's row (-1: none).
  model() {
    sync();
    const tree = buildTree();
    const toks = norm(this.filter).split(/\s+/).filter(Boolean);
    const filtering = toks.length > 0;
    let hits = 0;
    let total = 0;
    const mark = (n) => {
      total++;
      const hay = n.all.join(" ");
      n.hit = !filtering || toks.every((tk) => hay.includes(tk) || (tk.length >= 3 && n.all.some((f) => subsequence(tk, f))));
      if (filtering && n.hit) hits++;
      n.keep = n.hit;
      for (const c of n.children) {
        mark(c);
        if (c.keep) n.keep = true;
      }
    };
    tree.forEach(mark);

    const rows = [];
    // `guides`: for each ancestor below the space, whether its line continues past this row.
    // `last`: this row ends its parent's list (└ rather than ├). Spaces are roots: no lines.
    const walk = (list, guides, depth) => {
      const shown = list.filter((n) => n.keep);
      shown.forEach((n, i) => {
        const last = i === shown.length - 1;
        rows.push({ n, depth, dimmed: filtering && !n.hit, guides: depth === 0 ? [] : guides, last });
        if (n.children.length) {
          walk(n.children, depth === 0 ? [] : [...guides, !last], depth + 1);
        }
      });
    };
    walk(tree, [], 0);

    let selIdx = rows.findIndex((r) => r.n.key === this.sel && r.n.kind === "pane");
    if (selIdx < 0) {
      this.sel = this.defaultKey(rows);
      selIdx = rows.findIndex((r) => r.n.key === this.sel);
    }
    return { rows, selIdx, hits, total, filtering };
  }

  // The panes whose screens the preview shows: the selected pane.
  targets(n) {
    return n?.kind === "pane" ? [n] : [];
  }

  // A terminal's screen as the core would paint it: `hc attach --observe` is read-only (never
  // types, never resizes) and starts with a full paint of the screen. The stream never ends on its
  // own, so a perl wrapper reads it until it goes quiet (the paint is a burst of a few ms), then
  // kills the viewer: usually 60-80 ms in all. No signals or timers, so it works in any environment.
  async snapshot(addr) {
    let d = terminals().find((x) => x.address === addr); // the app already knows the size
    if (!(d?.cols > 0 && d?.rows > 0)) {
      const r = await hc(["get", addr, "--json"]);
      if (r.code !== 0) throw new Error(r.stderr.trim() || "hc get failed");
      const j = JSON.parse(r.stdout);
      d = j.terminal ?? j;
    }
    const remote = addr.includes("/"); // a machine over ssh is slower to start and to stream
    const perl = [
      "use IO::Select; use Time::HiRes qw(time);",
      `my ($idle, $cap) = (${remote ? 0.4 : 0.04}, ${remote ? 3 : 0.8});`,
      "my $pid = open(my $fh, '-|', @ARGV) or exit 127;",
      "my $sel = IO::Select->new($fh); my ($buf, $got, $t0) = ('', 0, time);",
      "while (1) { my $left = $cap - (time - $t0); last if $left <= 0;",
      "  my @r = $sel->can_read($got ? $idle : $left); last unless @r;",
      "  my $n = sysread($fh, $buf, 65536, length $buf); last unless $n; $got = 1; }",
      "kill 9, $pid; waitpid($pid, 0); binmode(STDOUT); print $buf;",
    ].join("\n");
    const r = await exec("perl", ["-e", perl, "hc", "attach", "--observe", addr], { timeout: 8000 });
    if (!r.stdout.includes("\x1b[2J")) throw new Error(r.stderr.trim() || "no paint received");
    return { raw: r.stdout, cols: d.cols, rows: d.rows };
  }

  // Plain text from `hc read` (about 10 ms): shown at once while the coloured version loads,
  // and used when the observe stream isn't available.
  async plain(addr, cx, onlyIfEmpty) {
    try {
      const r = await hc(["read", addr, "--json"]);
      const text = r.code === 0 ? (JSON.parse(r.stdout).text ?? "") : `(cannot read ${addr}: ${r.stderr.trim() || "exit " + r.code})`;
      if (onlyIfEmpty && this.screens[addr]) return;
      if (this.screens[addr]?.text === text) return;
      this.screens[addr] = { at: Date.now(), text };
      cx.notify();
    } catch (e) {
      if (!this.screens[addr]) {
        this.screens[addr] = { at: Date.now(), text: `(cannot read ${addr}: ${e})` };
        cx.notify();
      }
    }
  }

  // Fetch one pane's screen into the cache (coloured; plain text if there's no observe stream).
  async fetchOne(addr, cx) {
    if (this.inflight.has(addr)) return;
    this.inflight.add(addr);
    try {
      const snap = await this.snapshot(addr);
      const prev = this.screens[addr];
      if (prev?.raw === snap.raw) prev.at = Date.now();
      else {
        const scr = new Screen(snap.cols, snap.rows);
        scr.write(snap.raw);
        this.screens[addr] = { at: Date.now(), raw: snap.raw, scr };
        if (this.shown().has(addr)) cx.notify();
      }
    } catch {
      await this.plain(addr, cx, false); // no observe stream (perl or hc missing, an old core)
    } finally {
      this.inflight.delete(addr);
    }
  }

  // The terminals the preview is showing right now.
  shown() {
    const m = this.model();
    return new Set(this.targets(m.rows[m.selIdx]?.n).map((n) => n.p.terminal));
  }

  // Keep the selected pane fresh (about once a second).
  pull(cx) {
    if (checking()) return;
    for (const addr of this.shown()) {
      if (!addr || Date.now() - (this.screens[addr]?.at ?? 0) < 900) continue;
      cx.spawn((cx) => this.fetchOne(addr, cx));
    }
  }

  // Snapshot every pane in the background, nearest to the selection first, so that moving the
  // selection shows a colour preview that is already there. `fresh`: ms before a snapshot is redone.
  prefetch(cx, fresh = 0) {
    if (checking()) return;
    const m = this.model();
    const list = m.rows.filter((r) => r.n.kind === "pane" && r.n.p.terminal);
    const at = Math.max(0, list.findIndex((r) => r.n.key === this.sel));
    const todo = list
      .map((r, i) => [Math.abs(i - at), r.n.p.terminal])
      .sort((a, b) => a[0] - b[0])
      .map((x) => x[1])
      .filter((a, i, all) => all.indexOf(a) === i && !this.inflight.has(a) && Date.now() - (this.screens[a]?.at ?? 0) > fresh);
    let next = 0;
    const worker = async (cx) => {
      while (next < todo.length) await this.fetchOne(todo[next++], cx);
    };
    for (let k = 0; k < 3; k++) cx.spawn(worker); // three at a time
  }

  // ---- actions ------------------------------------------------------------

  // Scroll so pane row i shows together with the headings right above it (its tab, its
  // space). scroll_to_item only does the smallest move for one row, so work out from the
  // rows' heights which end is out of view: the headings above, or the pane below.
  reveal(rows, i) {
    if (i < 0) return;
    let j = i;
    while (j > 0 && rows[j - 1].n.kind !== "pane") j--; // first heading above this pane
    let y = 6; // the list's padding
    let headTop = 0;
    let bottom = 0;
    rows.forEach((r, k) => {
      const space = r.n.kind === "space";
      if (space && k > 0) y += 10;
      if (k === j) headTop = y;
      if (k === i) bottom = y + (space ? SPACE_H : ROW_H);
      y += space ? SPACE_H + 2 : ROW_H;
    });
    const off = this.scroll.offset().y;
    const view = this.scroll.viewport_size().height;
    if (headTop < off + 2) this.scroll.scroll_to_item(j);
    else if (bottom > off + view - 2) this.scroll.scroll_to_item(i);
  }

  // Row indexes of the selectable (pane) rows.
  paneRows(m) {
    return m.rows.map((r, i) => (r.n.kind === "pane" ? i : -1)).filter((i) => i >= 0);
  }

  // Select the pane `to` (0-based among panes) and make it visible.
  pick(m, to, cx) {
    const idx = this.paneRows(m);
    if (!idx.length) return;
    const i = idx[Math.max(0, Math.min(idx.length - 1, to))];
    this.sel = m.rows[i].n.key;
    this.reveal(m.rows, i);
    this.pull(cx);
    cx.notify();
  }

  // Move by panes, hopping over the space and tab headings (wraps around).
  move(delta, cx) {
    const m = this.model();
    const idx = this.paneRows(m);
    if (!idx.length) return;
    const at = Math.max(0, idx.indexOf(m.selIdx));
    const to = (((at + delta) % idx.length) + idx.length) % idx.length;
    this.pick(m, to, cx);
  }

  // Enter always lands on a pane, and gives it the keyboard.
  go(n) {
    if (n?.kind !== "pane") return;
    this.dismiss();
    run("tab.select", { id: n.p.tab });
    run("pane.focus", { pane: n.p.pane });
  }

  closeSelected() {
    const m = this.model();
    const n = m.rows[m.selIdx]?.n;
    if (n?.kind !== "pane") return;
    this.dismiss();
    run("pane.close", { pane: n.p.pane });
  }

  // ---- drawing ------------------------------------------------------------

  glyph(t, st) {
    if (st === "working") return div().w(14).flex_none().text_color(t.working).frames(SPIN, 90);
    return div().w(14).flex_none().text_color(st ? (t[st] ?? t.dim) : t.dim).child(st === "idle" ? "○" : st ? "●" : "·");
  }

  header(t, title, right) {
    return h_flex()
      .h(HEAD_H)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .text_size(fs(11))
      .text_color(t.dim)
      .child(div().flex_none().font_semibold().text_color(t.muted).child(title))
      .child(div().flex_1().min_w(0).truncate().child(right ?? ""));
  }

  // The tree lines, drawn as shapes so they join up in any (even proportional) font:
  // one cell per ancestor level, then the ├ / └ elbow into this row.
  guides(t, r) {
    if (r.depth === 0) return [];
    const x = Math.floor(INDENT / 2);
    const line = (el) => el.absolute().w(1).bg(t.dim).left(x);
    const cell = (i) => div().flex_none().relative().w(INDENT).h(ROW_H);
    const cells = r.guides.map((go, i) => cell(i).when(go, (el) => el.child(line(div()).top(0).bottom(0))));
    cells.push(
      cell(-1)
        .child(line(div()).top(0).bottom(r.last ? ROW_H / 2 : 0))
        .child(div().absolute().h(1).bg(t.dim).left(x).w(INDENT - x - 2).top(Math.floor(ROW_H / 2))),
    );
    return cells;
  }

  // A small rounded label (branch, machine, state).
  chip(t, text, color) {
    return div().flex_none().max_w(200).truncate().px(6).py(1).rounded(4).bg(t.raised).text_size(fs(10.5)).text_color(color ?? t.muted).child(text);
  }

  row(t, r, selected, i) {
    if (r.n.kind === "space") return this.spaceRow(t, r, i);
    if (r.n.kind === "tab") return this.tabRow(t, r);
    return this.paneRow(t, r, selected);
  }

  // A space: a heading card with its sidebar colour.
  spaceRow(t, r, i) {
    const s = r.n.s;
    const total = s.tabs.reduce((a, x) => a + x.panes, 0);
    return h_flex()
      .flex_none()
      .h(SPACE_H)
      .mt(i === 0 ? 0 : 10)
      .mb(2)
      .px(8)
      .gap(8)
      .items_center()
      .rounded(7)
      .bg(t.surface)
      .child(
        h_flex()
          .size(18)
          .flex_none()
          .rounded(5)
          .bg(spaceColor(t, s))
          .items_center()
          .justify_center()
          .text_size(fs(10.5))
          .font_bold()
          .text_color("#ffffff")
          .child([...s.name][0]?.toUpperCase() ?? "?"),
      )
      .child(div().flex_none().max_w(240).truncate().font_semibold().text_color(r.dimmed ? t.dim : t.foreground).child(s.name))
      .when(!!s.branch, (el) => el.child(this.chip(t, `⎇ ${s.branch}`)))
      .when(!!s.machine, (el) => el.child(this.chip(t, `@ ${s.machine}`)))
      .child(div().flex_1())
      .child(div().flex_none().text_size(fs(11)).text_color(t.dim).child(`${total} pane${total === 1 ? "" : "s"}`))
      .when(!!s.status, (el) => el.child(this.glyph(t, s.status)));
  }

  // A tab: a quiet heading the tree lines hang off.
  tabRow(t, r) {
    const { tab } = r.n;
    return h_flex()
      .flex_none()
      .h(ROW_H)
      .px(8)
      .items_center()
      .children(this.guides(t, r))
      .child(div().flex_none().max_w(260).truncate().text_size(fs(12)).font_semibold().text_color(r.dimmed ? t.dim : t.muted).child(tabName(tab)))
      .child(div().flex_none().pl(8).text_size(fs(11)).text_color(t.dim).child(`${tab.panes} pane${tab.panes === 1 ? "" : "s"}`))
      .when(tab.zoomed, (el) => el.child(div().flex_none().pl(6).child(this.chip(t, "zoomed"))))
      .when(tab.settled, (el) => el.child(div().flex_none().pl(6).child(this.chip(t, "settled"))));
  }

  // A pane: the only selectable row. Program icon, name, where it is, and its state.
  paneRow(t, r, selected) {
    const n = r.n;
    const p = n.p;
    const here = p.focused && n.s.active && n.tab.active;
    const tag = n.status === "blocked" ? ["needs you", t.blocked] : n.status === "done" ? ["finished", t.done] : null;
    const icon = programIcon(p.program, 14, selected ? t.foreground : t.muted);
    return h_flex()
      .id(`tl-${n.key}`)
      .relative()
      .flex_none()
      .h(ROW_H)
      .px(8)
      .items_center()
      .rounded(6)
      .when(selected, (el) => el.bg(t.selected).child(div().absolute().left(0).top(5).bottom(5).w(2).rounded(1).bg(t.accent)))
      .hover((s) => s.bg(selected ? t.selected : t.hover))
      .cursor_pointer()
      .on_click((_e, cx) => this.go(n, cx))
      .children(this.guides(t, r))
      .child(div().flex_none().w(14).h(14).mr(8).items_center().justify_center().text_color(t.dim).child(icon ?? (p.terminal ? "›" : "▦")))
      .child(
        div()
          .flex_none()
          .max_w(260)
          .truncate()
          .text_color(r.dimmed ? t.dim : t.foreground)
          .when(here || selected, (el) => el.font_semibold())
          .child(paneName(p)),
      )
      .when(here, (el) => el.child(div().flex_none().pl(8).child(this.chip(t, "current", t.accent))))
      .child(div().flex_1().min_w(0).truncate().pl(10).text_size(fs(11.5)).text_color(t.dim).child(paneDim(p, false)))
      .when(!!p.branch, (el) => el.child(div().flex_none().pl(8).child(this.chip(t, `⎇ ${p.branch}`))))
      .when(!!tag, (el) => el.child(div().flex_none().pl(8).text_size(fs(10.5)).text_color(tag[1]).child(tag[0])))
      .when(!!n.status, (el) => el.child(div().flex_none().pl(6).child(this.glyph(t, n.status))));
  }

  card(t, n, lines) {
    const p = n.p;
    const entry = p.terminal ? this.screens[p.terminal] : null;
    let body; // elements (rich) or strings (plain)
    let faded = false;
    if (!p.terminal) [body, faded] = [[`mod pane · ${p.mod ?? p.title}`], true];
    else if (!entry) [body, faded] = [["loading…"], true];
    else if (entry.scr) {
      body = this.richLines(t, n, entry.scr, lines);
      if (!body.length) [body, faded] = [["(empty screen)"], true];
    } else if (entry.text.trim() === "") [body, faded] = [["(empty screen)"], true];
    else body = tail(entry.text, lines);
    return v_flex()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .child(
        h_flex()
          .h(CARD_HEAD_H)
          .flex_none()
          .px(10)
          .gap(6)
          .items_center()
          .bg(t.surface)
          .text_size(fs(11.5))
          .child(this.glyph(t, p.status))
          .child(div().flex_none().font_semibold().text_color(t.foreground).child(paneName(p)))
          .child(div().flex_1().min_w(0).truncate().pl(6).text_color(t.dim).child(paneDim(p)))
          .when(p.focused && n.s.active && n.tab.active, (el) => el.child(div().flex_none().text_color(t.accent).child("focused"))),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_hidden()
          .px(10)
          .py(6)
          .bg(t.background)
          .font_family(TERM.family)
          .font_weight(TERM.weight)
          .text_size(TERM.size)
          .text_color(faded ? t.dim : t.foreground)
          .children(body.map((l) => (typeof l === "string" ? div().flex_none().h(LINE_H).truncate().child(l) : l))),
      );
  }

  // The bottom `lines` rows of an emulated screen, as styled rows. The focused pane shows its cursor.
  richLines(t, n, scr, lines) {
    const cursor = n.p.focused && n.s.active && n.tab.active && scr.cursorVisible;
    const last = Math.max(scr.lastRow(), cursor ? scr.y : -1);
    if (last < 0) return [];
    const out = [];
    for (let y = Math.max(0, last - lines + 1); y <= last; y++) out.push(this.richLine(t, scr.lineRuns(y, cursor && y === scr.y ? scr.x : -1)));
    return out;
  }

  richLine(t, runs) {
    return h_flex()
      .flex_none()
      .w_full()
      .min_w(0)
      .h(LINE_H)
      .overflow_hidden()
      .children(
        runs.map((r) => {
          const { fg, bg } = runColors(t, r);
          return div()
            .flex_none()
            .whitespace_nowrap()
            .text_color(fg)
            .when(!!bg, (el) => el.bg(bg))
            .when(!!(r.fl & BOLD), (el) => el.font_weight(TERM.bold))
            .when(!!(r.fl & ITALIC), (el) => el.italic())
            .when(!!(r.fl & UNDERLINE), (el) => el.underline())
            .when(!!(r.fl & STRIKE), (el) => el.line_through())
            .child(r.text);
        }),
      );
  }

  preview(t, n) {
    const cards = this.targets(n);
    if (!n || !cards.length) {
      return v_flex().flex_1().items_center().justify_center().text_color(t.dim).text_size(fs(12)).child("No panes match.");
    }
    const k = cards.length;
    const avail = Math.max(0, this.pvH - HEAD_H - (k - 1)); // the cards' share
    const lines = Math.max(2, Math.floor((avail / k - CARD_HEAD_H - 12) / LINE_H));
    return v_flex()
      .flex_1()
      .min_h(0)
      .gap(1)
      .bg(t.border)
      .children(cards.map((c) => this.card(t, c, lines)));
  }

  caption(n) {
    if (!n) return "";
    if (n.kind === "space") return `${n.s.name} › active tab`;
    if (n.kind === "tab") return `${n.s.name} › ${tabName(n.tab)}`;
    return `${n.s.name} › ${tabName(n.tab)} › ${paneName(n.p)}`;
  }

  hint(t, key, text) {
    return h_flex()
      .gap(5)
      .items_center()
      .child(div().px(5).py(1).rounded(4).bg(t.raised).text_size(fs(10.5)).text_color(t.muted).child(key))
      .child(div().text_color(t.dim).child(text));
  }

  render() {
    const t = theme();
    const m = this.model();
    const sel = m.rows[m.selIdx]?.n;
    const W = this.size?.width ?? 1000;
    const leftW = Math.max(320, Math.round((W - 28 - 10) * 0.42));

    return v_flex()
      .id("herdr-telescope")
      .track_focus(this.handle)
      .size_full()
      .p(14)
      .gap(10)
      .bg(t.popover)
      .when(!!UI_FAMILY, (el) => el.font_family(UI_FAMILY))
      .text_size(fs(13))
      .on_size_change((size, cx) => {
        const w = size.width / settings().zoom;
        if (!this.size || Math.abs(this.size.width - w) > 0.5) {
          this.size = { width: w };
          cx.notify();
        }
      })
      .on_key_down((e, cx) => {
        const k = e.key;
        const ctrl = e.modifiers.control;
        if (k === "escape") return this.dismiss();
        if (k === "down" || (ctrl && (k === "n" || k === "j"))) this.move(1, cx);
        else if (k === "up" || (ctrl && (k === "p" || k === "k"))) this.move(-1, cx);
        else if (ctrl && k === "d") return this.closeSelected();
        else return;
        cx.stop_propagation();
      })
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .gap(10)
          // Search and results: one column, as wide as the list
          .child(
            v_flex()
              .w(leftW)
              .h_full()
              .flex_none()
              .min_h(0)
              .gap(10)
              .child(
                h_flex()
                  .h(36)
                  .flex_none()
                  .px(12)
                  .gap(8)
                  .items_center()
                  .rounded(8)
                  .border_1()
                  .border_color(t.accent)
                  .bg(t.background)
                  .child(div().text_color(t.accent).child("❯"))
                  .child(Input.new(this.input).flex_1().h_full().text_size(fs(13)).text_color(t.foreground))
                  .when(m.filtering, (el) => el.child(div().flex_none().text_size(fs(11)).text_color(t.dim).child(`${m.hits} / ${m.total}`))),
              )
              .child(
            v_flex()
              .flex_1()
              .min_h(0)
              .rounded(8)
              .border_1()
              .border_color(t.border)
              .overflow_hidden()
              .child(this.header(t, "Panes", `${m.rows.filter((r) => r.n.kind === "pane").length}${m.filtering ? " matching" : ""}`))
              .child(
                m.rows.length
                  ? v_flex()
                      .id("tl-list")
                      .flex_1()
                      .min_h(0)
                      .p(6)
                      .text_size(fs(13))
                      .overflow_y_scrollbar()
                      .track_scroll(this.scroll)
                      .children(m.rows.map((r, i) => this.row(t, r, i === m.selIdx, i)))
                  : v_flex().flex_1().items_center().justify_center().text_size(fs(12)).text_color(t.dim).child("No matches"),
              ),
              ),
          )
          // Preview
          .child(
            v_flex()
              .id("tl-preview")
              .flex_1()
              .h_full()
              .min_w(0)
              .min_h(0)
              .rounded(8)
              .border_1()
              .border_color(t.border)
              .overflow_hidden()
              .on_size_change((size, cx) => {
                const h = size.height / settings().zoom;
                if (Math.abs(h - this.pvH) > 0.5) {
                  this.pvH = h;
                  cx.notify();
                }
              })
              .child(this.header(t, "Preview", this.caption(sel)))
              .child(this.preview(t, sel)),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .gap(16)
          .px(4)
          .text_size(fs(11))
          .child(this.hint(t, "↑↓", "move"))
          .child(this.hint(t, "⏎", "go"))
          .child(this.hint(t, "^d", "close pane"))
          .child(this.hint(t, "esc", "leave")),
      );
  }
}
