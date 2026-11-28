import { Screen, BOLD, UNDERLINE } from "../mods/herdr-telescope/vt.js";
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got ", JSON.stringify(got), "\n  want", JSON.stringify(want)); } else console.log("ok  ", name); };
const rows = (s, n) => Array.from({ length: n ?? s.rows }, (_, y) => s.lineText(y));

// scroll region + SU: rows 2..4 (1-based) scroll up one, row 1 and 5 stay
let s = new Screen(10, 5); s.write("A\r\nB\r\nC\r\nD\r\nE"); s.write("\x1b[2;4r\x1b[1S\x1b[r");
eq("scroll region SU", rows(s), ["A", "C", "D", "", "E"]);
// scroll down (SD) inside a region
s = new Screen(10, 5); s.write("A\r\nB\r\nC\r\nD\r\nE"); s.write("\x1b[2;4r\x1b[1T");
eq("scroll region SD", rows(s), ["A", "", "B", "C", "E"]);
// linefeed at the bottom of a region scrolls only the region
s = new Screen(10, 5); s.write("A\r\nB\r\nC\r\nD\r\nE\x1b[2;4r\x1b[4;1H\n");
eq("LF at region bottom", rows(s), ["A", "C", "D", "", "E"]);
// reverse index at region top
s = new Screen(10, 5); s.write("A\r\nB\r\nC\r\nD\r\nE\x1b[2;4r\x1b[2;1H\x1bM");
eq("RI at region top", rows(s), ["A", "", "B", "C", "E"]);
// insert / delete lines, chars
s = new Screen(10, 4); s.write("1\r\n2\r\n3\r\n4\x1b[2;1H\x1b[1L");
eq("IL", rows(s), ["1", "", "2", "3"]);
s = new Screen(10, 4); s.write("1\r\n2\r\n3\r\n4\x1b[2;1H\x1b[1M");
eq("DL", rows(s), ["1", "3", "4", ""]);
s = new Screen(10, 1); s.write("abcdef\x1b[1;3H\x1b[2P");
eq("DCH", rows(s), ["abef"]);
s = new Screen(10, 1); s.write("abcdef\x1b[1;3H\x1b[2@");
eq("ICH", rows(s), ["ab  cdef"]);
s = new Screen(10, 1); s.write("abcdef\x1b[1;2H\x1b[3X");
eq("ECH", rows(s), ["a   ef"]);
s = new Screen(10, 1); s.write("ab\x1b[3b");
eq("REP", rows(s), ["abbbb"]);
// erase display / line
s = new Screen(5, 3); s.write("aaaaa\r\nbbbbb\r\nccccc\x1b[2;3H\x1b[J");
eq("ED0", rows(s), ["aaaaa", "bb", ""]);
s = new Screen(5, 3); s.write("aaaaa\r\nbbbbb\r\nccccc\x1b[2;3H\x1b[1J");
eq("ED1", rows(s), ["", "   bb", "ccccc"]);
s = new Screen(5, 1); s.write("abcde\x1b[1;3H\x1b[1K");
eq("EL1", rows(s), ["   de"]);
// autowrap + pending wrap
s = new Screen(4, 3); s.write("abcdefg");
eq("autowrap", rows(s), ["abcd", "efg", ""]);
s = new Screen(4, 2); s.write("abcd\r\nef");
eq("pending wrap then CRLF", rows(s), ["abcd", "ef"]);
// wide chars take two cells and don't split at the edge
s = new Screen(5, 2); s.write("a世b");
eq("wide char", rows(s), ["a世b", ""]);
s = new Screen(3, 2); s.write("ab世");
eq("wide char wraps whole", rows(s), ["ab", "世"]);
// combining mark joins previous cell
s = new Screen(5, 1); s.write("éx");
eq("combining", rows(s), ["éx"]);
// alt screen: enter, draw, leave restores main and cursor
s = new Screen(6, 2); s.write("main\x1b[?1049hALT\x1b[?1049l");
eq("alt screen restores main", rows(s), ["main", ""]);
s = new Screen(6, 2); s.write("main\x1b[?1049h\x1b[HALT");
eq("alt screen shows alt", rows(s), ["ALT", ""]);
// save / restore cursor
s = new Screen(8, 2); s.write("ab\x1b7\x1b[2;1Hxy\x1b8Z");
eq("save/restore", rows(s), ["abZ", "xy"]);
// SGR: colours, 256, truecolour, bold/underline, reset, colon form
s = new Screen(20, 1); s.write("\x1b[1;31mR\x1b[0m\x1b[38;5;208mO\x1b[38;2;1;2;3mT\x1b[4mU\x1b[0m\x1b[48;5;2mG\x1b[0m\x1b[38:2::9:8:7mC");
const runs = s.lineRuns(0);
eq("SGR runs", runs.map((r) => [r.text, r.fg, r.bg, r.fl]), [["R", 1, null, BOLD], ["O", 208, null, 0], ["T", "#010203", null, 0], ["U", "#010203", null, UNDERLINE], ["G", null, 2, 0], ["C", "#090807", null, 0]]);
// bright colours
s = new Screen(5, 1); s.write("\x1b[91ma\x1b[102mb");
eq("bright", s.lineRuns(0).map((r) => [r.fg, r.bg]), [[9, null], [9, 10]]);
// cursor shown as inverted cell
s = new Screen(5, 1); s.write("ab"); 
eq("cursor cell", s.lineRuns(0, 2).map((r) => [r.text, r.fl]), [["ab", 0], [" ", 16]]);
// OSC / DCS ignored, both terminators
s = new Screen(10, 1); s.write("a\x1b]2;title\x07b\x1b]0;x\x1b\\c\x1bPq\x1b\\d");
eq("OSC/DCS ignored", rows(s), ["abcd"]);
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
