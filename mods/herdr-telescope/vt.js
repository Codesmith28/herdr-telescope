// A small terminal emulator: replays the VT stream `hc attach --observe` sends (a full
// first paint of the screen, then live bytes) into a grid of styled cells.
//
// It is enough for previews, not a full terminal: text with colours (16 / 256 / truecolor)
// and bold, dim, italic, underline, strike, inverse; cursor movement; erase / insert /
// delete; scroll regions; the alternate screen. Everything else (mouse, keyboard
// protocols, titles, images) is parsed and ignored.

export const BOLD = 1;
export const DIM = 2;
export const ITALIC = 4;
export const UNDERLINE = 8;
export const INVERSE = 16;
export const INVISIBLE = 32;
export const STRIKE = 64;
const TAIL = 128; // the right half of a double-width character

// 0 = zero width (combining), 2 = double width, else 1.
function width(cp) {
  if (cp < 0x300) return 1;
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x20e3) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f680 && cp <= 0x1f6ff) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2;
  return 1;
}

const hex2 = (n) => Math.max(0, Math.min(255, n | 0)).toString(16).padStart(2, "0");
const rgb = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

export class Screen {
  constructor(cols, rows) {
    this.cols = Math.max(1, cols | 0);
    this.rows = Math.max(1, rows | 0);
    this.reset();
  }

  reset() {
    this.pen = { fg: null, bg: null, fl: 0 }; // fg / bg: null (default), 0..255 (palette) or "#rrggbb"
    this.main = this.newGrid();
    this.alt = null;
    this.g = this.main;
    this.x = 0;
    this.y = 0;
    this.wrap = false; // the cursor is past the last column, waiting to wrap
    this.top = 0;
    this.bot = this.rows - 1;
    this.autowrap = true;
    this.cursorVisible = true;
    this.saved = null;
    this.savedMain = null;
    this.state = 0; // 0 text, 1 ESC, 2 CSI, 3 OSC, 4 DCS/APC/PM/SOS, 5 skip one, 6 ESC inside a string
    this.buf = "";
    this.lastCh = 0;
  }

  blank() {
    return { ch: " ", fg: null, bg: this.pen.bg, fl: 0 };
  }
  blankRow() {
    return Array.from({ length: this.cols }, () => this.blank());
  }
  newGrid() {
    return Array.from({ length: this.rows }, () => this.blankRow());
  }

  // ---- input --------------------------------------------------------------

  write(str) {
    for (const ch of str) {
      const cp = ch.codePointAt(0);
      switch (this.state) {
        case 0:
          this.ground(cp);
          break;
        case 1:
          this.esc(ch);
          break;
        case 2:
          if (cp >= 0x40 && cp <= 0x7e) {
            this.state = 0;
            this.csi(this.buf, ch);
            this.buf = "";
          } else if (cp === 0x1b) {
            this.state = 1; // an interrupted sequence
            this.buf = "";
          } else if (cp >= 0x20) this.buf += ch;
          break;
        case 3:
        case 4:
          if (cp === 0x07 && this.state === 3) this.state = 0;
          else if (cp === 0x9c) this.state = 0;
          else if (cp === 0x1b) this.state = 6;
          break;
        case 5:
          this.state = 0;
          break;
        case 6:
          if (ch === "\\") this.state = 0;
          else {
            this.state = 1;
            this.esc(ch);
          }
          break;
      }
    }
  }

  ground(cp) {
    if (cp >= 0x20 && cp !== 0x7f) return this.put(cp);
    switch (cp) {
      case 0x1b:
        this.state = 1;
        break;
      case 0x08:
        this.x = Math.max(0, this.x - 1);
        this.wrap = false;
        break;
      case 0x09:
        this.x = Math.min(this.cols - 1, (this.x + 8) & ~7);
        this.wrap = false;
        break;
      case 0x0a:
      case 0x0b:
      case 0x0c:
        this.lf();
        break;
      case 0x0d:
        this.x = 0;
        this.wrap = false;
        break;
    }
  }

  esc(ch) {
    this.state = 0;
    switch (ch) {
      case "[":
        this.state = 2;
        this.buf = "";
        break;
      case "]":
        this.state = 3;
        break;
      case "P":
      case "X":
      case "^":
      case "_":
        this.state = 4;
        break;
      case "(":
      case ")":
      case "*":
      case "+":
      case "#":
      case "%":
      case " ":
        this.state = 5;
        break;
      case "7":
        this.save();
        break;
      case "8":
        this.restore();
        break;
      case "D":
        this.lf();
        break;
      case "E":
        this.x = 0;
        this.lf();
        break;
      case "M":
        if (this.y === this.top) this.scrollDown(1);
        else this.y = Math.max(0, this.y - 1);
        break;
      case "c":
        this.reset();
        break;
      case "\x1b":
        this.state = 1;
        break;
    }
  }

  csi(buf, final) {
    let s = buf;
    let priv = "";
    if (s && "?<=>".includes(s[0])) {
      priv = s[0];
      s = s.slice(1);
    }
    const inter = /[ -/]+$/.exec(s)?.[0] ?? "";
    if (inter) s = s.slice(0, -inter.length);
    const raw = s === "" ? [] : s.split(";");
    const p = raw.map((v) => parseInt(v, 10) || 0);
    const n = (i, d = 1) => (p[i] > 0 ? p[i] : d);
    const cols = this.cols;
    const rows = this.rows;

    if (inter === "!" && final === "p") return this.softReset();
    if (inter || (priv && priv !== "?")) return; // cursor style, keyboard protocols, ...

    if (priv === "?") {
      if (final === "h" || final === "l") {
        const on = final === "h";
        for (const m of p) {
          if (m === 1049 || m === 1047 || m === 47) this.screen(on, m === 1049);
          else if (m === 25) this.cursorVisible = on;
          else if (m === 7) this.autowrap = on;
        }
      }
      return;
    }

    switch (final) {
      case "A":
        this.y = Math.max(0, this.y - n(0));
        this.wrap = false;
        break;
      case "B":
      case "e":
        this.y = Math.min(rows - 1, this.y + n(0));
        this.wrap = false;
        break;
      case "C":
      case "a":
        this.x = Math.min(cols - 1, this.x + n(0));
        this.wrap = false;
        break;
      case "D":
        this.x = Math.max(0, this.x - n(0));
        this.wrap = false;
        break;
      case "E":
        this.y = Math.min(rows - 1, this.y + n(0));
        this.x = 0;
        this.wrap = false;
        break;
      case "F":
        this.y = Math.max(0, this.y - n(0));
        this.x = 0;
        this.wrap = false;
        break;
      case "G":
      case "`":
        this.x = Math.min(cols - 1, n(0) - 1);
        this.wrap = false;
        break;
      case "H":
      case "f":
        this.y = Math.min(rows - 1, n(0) - 1);
        this.x = Math.min(cols - 1, n(1) - 1);
        this.wrap = false;
        break;
      case "d":
        this.y = Math.min(rows - 1, n(0) - 1);
        this.wrap = false;
        break;
      case "I":
        for (let i = 0; i < n(0); i++) this.x = Math.min(cols - 1, (this.x + 8) & ~7);
        break;
      case "Z":
        for (let i = 0; i < n(0); i++) this.x = Math.max(0, (this.x - 1) & ~7);
        break;
      case "J":
        this.eraseDisplay(p[0] || 0);
        break;
      case "K":
        this.eraseLine(p[0] || 0);
        break;
      case "L":
        if (this.y >= this.top && this.y <= this.bot) this.insertLines(n(0));
        break;
      case "M":
        if (this.y >= this.top && this.y <= this.bot) this.deleteLines(n(0));
        break;
      case "@":
        this.insertChars(n(0));
        break;
      case "P":
        this.deleteChars(n(0));
        break;
      case "X": {
        const row = this.g[this.y];
        for (let i = 0; i < n(0) && this.x + i < cols; i++) row[this.x + i] = this.blank();
        break;
      }
      case "S":
        this.scrollUp(n(0));
        break;
      case "T":
        this.scrollDown(n(0));
        break;
      case "b":
        for (let i = 0; i < n(0) && this.lastCh; i++) this.put(this.lastCh);
        break;
      case "m":
        this.sgr(raw);
        break;
      case "r": {
        const top = n(0) - 1;
        const bot = (p[1] > 0 ? p[1] : rows) - 1;
        if (top < bot && bot < rows) {
          this.top = top;
          this.bot = bot;
        } else {
          this.top = 0;
          this.bot = rows - 1;
        }
        this.x = 0;
        this.y = 0;
        this.wrap = false;
        break;
      }
      case "s":
        this.save();
        break;
      case "u":
        this.restore();
        break;
    }
  }

  // ---- text ---------------------------------------------------------------

  put(cp) {
    const w = width(cp);
    if (w === 0) {
      // A combining mark: it joins the character before the cursor.
      let px = this.wrap ? this.x : this.x - 1;
      const row = this.g[this.y];
      if (px >= 0 && row[px].fl & TAIL) px--;
      if (px >= 0) row[px].ch += String.fromCodePoint(cp);
      return;
    }
    this.lastCh = cp;
    if (this.wrap && this.autowrap) {
      this.x = 0;
      this.lf();
    }
    this.wrap = false;
    if (w === 2 && this.x === this.cols - 1) {
      if (this.autowrap) {
        this.g[this.y][this.x] = this.blank();
        this.x = 0;
        this.lf();
      } else return;
    }
    const row = this.g[this.y];
    const { fg, bg, fl } = this.pen;
    row[this.x] = { ch: String.fromCodePoint(cp), fg, bg, fl };
    if (w === 2 && this.x + 1 < this.cols) row[this.x + 1] = { ch: "", fg, bg, fl: fl | TAIL };
    this.x += w;
    if (this.x >= this.cols) {
      this.x = this.cols - 1;
      this.wrap = true;
    }
  }

  lf() {
    this.wrap = false;
    if (this.y === this.bot) this.scrollUp(1);
    else if (this.y < this.rows - 1) this.y++;
  }

  // ---- screen -------------------------------------------------------------

  scrollUp(k) {
    k = Math.min(k, this.bot - this.top + 1);
    for (let i = 0; i < k; i++) {
      this.g.splice(this.top, 1);
      this.g.splice(this.bot, 0, this.blankRow());
    }
  }
  scrollDown(k) {
    k = Math.min(k, this.bot - this.top + 1);
    for (let i = 0; i < k; i++) {
      this.g.splice(this.bot, 1);
      this.g.splice(this.top, 0, this.blankRow());
    }
  }
  insertLines(k) {
    k = Math.min(k, this.bot - this.y + 1);
    for (let i = 0; i < k; i++) {
      this.g.splice(this.bot, 1);
      this.g.splice(this.y, 0, this.blankRow());
    }
    this.x = 0;
    this.wrap = false;
  }
  deleteLines(k) {
    k = Math.min(k, this.bot - this.y + 1);
    for (let i = 0; i < k; i++) {
      this.g.splice(this.y, 1);
      this.g.splice(this.bot, 0, this.blankRow());
    }
    this.x = 0;
    this.wrap = false;
  }
  insertChars(k) {
    const row = this.g[this.y];
    k = Math.min(k, this.cols - this.x);
    for (let i = 0; i < k; i++) {
      row.splice(this.cols - 1, 1);
      row.splice(this.x, 0, this.blank());
    }
  }
  deleteChars(k) {
    const row = this.g[this.y];
    k = Math.min(k, this.cols - this.x);
    for (let i = 0; i < k; i++) {
      row.splice(this.x, 1);
      row.push(this.blank());
    }
  }
  eraseLine(mode) {
    const row = this.g[this.y];
    const from = mode === 0 ? this.x : 0;
    const to = mode === 1 ? this.x : this.cols - 1;
    for (let i = from; i <= to; i++) row[i] = this.blank();
  }
  eraseDisplay(mode) {
    if (mode === 0) {
      this.eraseLine(0);
      for (let y = this.y + 1; y < this.rows; y++) this.g[y] = this.blankRow();
    } else if (mode === 1) {
      this.eraseLine(1);
      for (let y = 0; y < this.y; y++) this.g[y] = this.blankRow();
    } else for (let y = 0; y < this.rows; y++) this.g[y] = this.blankRow();
  }
  screen(on, saveCursor) {
    if (on) {
      if (saveCursor) this.save();
      if (this.g === this.main) {
        this.alt = this.newGrid();
        this.g = this.alt;
      }
    } else if (this.g === this.alt) {
      this.g = this.main;
      this.alt = null;
      if (saveCursor) this.restore();
    }
  }
  save() {
    this.saved = { x: this.x, y: this.y, pen: { ...this.pen }, wrap: this.wrap };
  }
  restore() {
    const s = this.saved;
    if (!s) return;
    this.x = Math.min(this.cols - 1, s.x);
    this.y = Math.min(this.rows - 1, s.y);
    this.pen = { ...s.pen };
    this.wrap = s.wrap;
  }
  softReset() {
    this.pen = { fg: null, bg: null, fl: 0 };
    this.top = 0;
    this.bot = this.rows - 1;
    this.autowrap = true;
    this.cursorVisible = true;
  }

  // ---- colours and attributes ---------------------------------------------

  sgr(raw) {
    const pen = this.pen;
    if (!raw.length) raw = ["0"];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (r.includes(":")) {
        // Colon form: 38:2::r:g:b, 38:5:n, 4:3
        const sub = r.split(":").map((v) => parseInt(v, 10) || 0);
        if (sub[0] === 38 || sub[0] === 48) {
          const c = sub[1] === 5 ? sub[2] : sub[1] === 2 ? (sub.length >= 6 ? rgb(sub[3], sub[4], sub[5]) : rgb(sub[2], sub[3], sub[4])) : null;
          if (c !== null && c !== undefined) pen[sub[0] === 38 ? "fg" : "bg"] = c;
        } else if (sub[0] === 4) pen.fl = sub[1] === 0 ? pen.fl & ~UNDERLINE : pen.fl | UNDERLINE;
        continue;
      }
      const v = parseInt(r, 10) || 0;
      if (v === 0) {
        pen.fg = null;
        pen.bg = null;
        pen.fl = 0;
      } else if (v === 1) pen.fl |= BOLD;
      else if (v === 2) pen.fl |= DIM;
      else if (v === 3) pen.fl |= ITALIC;
      else if (v === 4 || v === 21) pen.fl |= UNDERLINE;
      else if (v === 7) pen.fl |= INVERSE;
      else if (v === 8) pen.fl |= INVISIBLE;
      else if (v === 9) pen.fl |= STRIKE;
      else if (v === 22) pen.fl &= ~(BOLD | DIM);
      else if (v === 23) pen.fl &= ~ITALIC;
      else if (v === 24) pen.fl &= ~UNDERLINE;
      else if (v === 27) pen.fl &= ~INVERSE;
      else if (v === 28) pen.fl &= ~INVISIBLE;
      else if (v === 29) pen.fl &= ~STRIKE;
      else if (v >= 30 && v <= 37) pen.fg = v - 30;
      else if (v >= 40 && v <= 47) pen.bg = v - 40;
      else if (v >= 90 && v <= 97) pen.fg = v - 90 + 8;
      else if (v >= 100 && v <= 107) pen.bg = v - 100 + 8;
      else if (v === 39) pen.fg = null;
      else if (v === 49) pen.bg = null;
      else if (v === 38 || v === 48 || v === 58) {
        const mode = parseInt(raw[i + 1], 10);
        let c = null;
        if (mode === 5) {
          c = parseInt(raw[i + 2], 10) || 0;
          i += 2;
        } else if (mode === 2) {
          c = rgb(parseInt(raw[i + 2], 10) || 0, parseInt(raw[i + 3], 10) || 0, parseInt(raw[i + 4], 10) || 0);
          i += 4;
        } else i += 1;
        if (v === 38) pen.fg = c;
        else if (v === 48) pen.bg = c;
      }
    }
  }

  // ---- reading the screen -------------------------------------------------

  static blankCell(c) {
    return c.ch === " " && c.bg === null && !(c.fl & (INVERSE | UNDERLINE | STRIKE));
  }

  // The last row with anything on it (-1 for an empty screen).
  lastRow() {
    for (let y = this.rows - 1; y >= 0; y--) if (this.g[y].some((c) => !Screen.blankCell(c) && c.ch !== "")) return y;
    return -1;
  }

  // Row y as runs of equally styled text: [{ text, fg, bg, fl }]. Trailing blanks are
  // dropped. `cursorX` (>= 0) draws the cursor as an inverted cell.
  lineRuns(y, cursorX = -1) {
    const row = this.g[y];
    let end = row.length;
    while (end > 0 && Screen.blankCell(row[end - 1])) end--;
    if (cursorX >= 0) end = Math.max(end, cursorX + 1);
    const runs = [];
    let cur = null;
    for (let x = 0; x < end; x++) {
      const c = row[x];
      if (c.fl & TAIL) continue;
      let fl = c.fl;
      if (x === cursorX) fl ^= INVERSE;
      const ch = c.ch === "" ? " " : c.ch;
      if (cur && cur.fg === c.fg && cur.bg === c.bg && cur.fl === fl) cur.text += ch;
      else runs.push((cur = { text: ch, fg: c.fg, bg: c.bg, fl }));
    }
    return runs;
  }

  // Plain text of row y (for tests).
  lineText(y) {
    return this.lineRuns(y).map((r) => r.text).join("");
  }
}
