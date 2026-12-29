// 印刷用の楽譜（コード譜と、コード弾き・リードの TAB 譜）。A4 縦、白黒で読める線だけで描く。リードの TAB 譜には画面用もある。
import { svgEl as el } from "./neck.js?v=351aa26c2be3";
import * as T from "./theory.js?v=351aa26c2be3";

const INK = "#000";
const text = (x, y, s, size, more = {}) =>
  el("text", { x, y, "font-size": size, fill: INK, "text-anchor": "middle", "dominant-baseline": "central", ...more }, s);
const line = (x1, y1, x2, y2, w = 1, more = {}) => el("line", { x1, y1, x2, y2, stroke: INK, "stroke-width": w, ...more });

/** 印刷用の小さな押さえ方の図。上が 1弦、左がヘッド側 */
export function chordBox(shape, label) {
  const L = 34, W = 42, G = 18, T0 = 14, N = 4;
  const max = Math.max(...shape.frets);
  const first = max <= N ? 1 : Math.min(...shape.frets.filter((f) => f > 0));
  const svg = el("svg", { viewBox: `0 0 ${L + W * N + 6} ${T0 + G * 5 + 28}`, role: "img", "aria-label": `${label} の押さえ方` });
  const y = (i) => T0 + G * (5 - i), x = (f) => L + W * (f - first + 0.5);
  for (let i = 0; i < 6; i++) {
    svg.append(line(L, y(i), L + W * N, y(i), 0.8 + (5 - i) * 0.25));
    if (shape.frets[i] === 0) svg.append(el("circle", { cx: L - 14, cy: y(i), r: 5, fill: "none", stroke: INK, "stroke-width": 1.6 }));
    if (shape.frets[i] < 0) for (const d of [-1, 1]) svg.append(line(L - 19, y(i) - 5 * d, L - 9, y(i) + 5 * d, 1.6));
  }
  for (let f = 0; f <= N; f++) svg.append(line(L + W * f, T0, L + W * f, T0 + G * 5, f === 0 && first === 1 ? 5 : 1));
  for (let f = 0; f < N; f++) if (first > 1 ? f === 0 : [2, 4].includes(f))
    svg.append(text(L + W * (f + 0.5), T0 + G * 5 + 18, first > 1 ? `${first}フレット` : f + 1, 14));
  const b = shape.barre;
  if (b) {
    svg.append(el("rect", { x: x(b.fret) - 8.5, y: y(b.to) - 8.5, width: 17, height: y(b.from) - y(b.to) + 17, rx: 8.5, fill: INK }));
    svg.append(text(x(b.fret), (y(b.from) + y(b.to)) / 2 + 0.5, b.finger, 14, { fill: "#fff", "font-weight": 700 }));
  }
  shape.frets.forEach((f, i) => {
    if (f <= 0 || (b && shape.fingers[i] === b.finger)) return;
    svg.append(el("circle", { cx: x(f), cy: y(i), r: 8.5, fill: INK }));
    svg.append(text(x(f), y(i) + 0.5, shape.fingers[i], 14, { fill: "#fff", "font-weight": 700 }));
  });
  return svg;
}

/**
 * 1 小節分のストローク。[{ beat: 何拍目か(0〜), half: 裏拍か, up: 上向きか }]
 * simple は 1 拍に 1 回。rock は 8 分音符で全部下向き。eight は「ジャーン ジャカ ンカ ジャカ」（4 拍子以外は裏拍も上向きで弾く形）
 */
export function strokes(pattern, beats) {
  const out = [];
  for (let b = 0; b < beats; b++) {
    const down = !(pattern === "eight" && beats === 4 && b === 2);
    if (down) out.push({ beat: b, half: false, up: false });
    if (pattern === "eight" && b > 0) out.push({ beat: b, half: true, up: true });
    if (pattern === "rock") out.push({ beat: b, half: true, up: false });
  }
  return out;
}

/** 弾く弦とフレット。上向きは細い方から 3 本だけ鳴らす。[[弦の並び番号, フレット]] */
export function played(shape, up) {
  const all = shape.frets.flatMap((f, i) => (f >= 0 ? [[i, f]] : []));
  return up ? all.slice(-3) : all;
}

const PAD = 34, BAR_W = 241, BARS = 4;
// リードの数字の書体。Windows と iPhone で字の幅が同じもの（数字は 1 字 0.556）
const DIGIT = { "font-family": "Arial, Helvetica, sans-serif", "dominant-baseline": "auto" }, DIGIT_W = 0.556;

/** 1 小節分のリードの音。1 つの音（同時に鳴らす数字）を 1 つの g にまとめ、線を隠す白い下地を敷く */
function leadNotes(notes, { x, y, step, size, least, height }) {
  // 隣の音までの幅。入らないときは least まで字を小さくし、それでも入らなければ幅だけ縮める
  const room = (notes.some((s) => s.half) ? step / 2 : step) - 1;
  const digits = Math.max(...notes.flatMap((s) => s.marks.map(([, f]) => String(f).length)));
  size = Math.min(size, Math.max(least, (room - 1) / (digits * DIGIT_W)));
  return notes.map((s) => {
    const g = el("g", { class: "tab-note", "data-n": s.n }), cx = x(s.beat, s.half);
    for (const [i, f] of s.marks) {
      const natural = String(f).length * size * DIGIT_W, width = Math.min(natural + 4, room);
      g.append(el("rect", { x: cx - width / 2, y: y(i) - height / 2, width, height, rx: 2, fill: "#fff" }),
        text(cx, y(i) + size * 0.36, f, size, { ...DIGIT, "font-weight": 700, ...(natural > width - 1 ? { textLength: width - 1, lengthAdjust: "spacingAndGlyphs" } : {}) }));
    }
    return g;
  });
}

/**
 * 1 段（per 小節まで）。bars は [{ no, chords: 拍ごとのコード名, notes }]、prev は直前の拍のコード名
 * notes（[{ beat, half, marks: [[弦の並び番号, フレット]], n }]）がある小節は、ストロークの代わりにその音を描く
 * screen は画面用。iPhone の幅でも読めるように字を大きくし、小節の番号をコード名の左に並べて高さを抑える
 */
function row(bars, prev, { tab, pattern, name, shapeOf, per = BARS, screen = false }) {
  const [NAME_Y, TAB_Y, GAP] = screen ? [11, 30, 16] : [16, 40, 13], tabH = tab ? GAP * 5 : 30, rowW = PAD + BAR_W * per + 2;
  const beatY = bars.every((b) => b.notes) ? 16 : 38; // 矢印がないときは、拍の番号を TAB のすぐ下に置く
  const height = tab ? TAB_Y + tabH + beatY + (screen ? 7 : 10) : 62;
  const svg = el("svg", { viewBox: `0 0 ${rowW} ${height}`, class: screen ? "tab-row" : "score-row", role: "img",
    "aria-label": bars.map((b) => `${b.no}小節 ${b.chords.map(name).join(" ")}`).join("、") });
  // 画面用は、書体が替わっても縦の位置がずれない置き方にし、番号と弦の線を薄くする
  const put = (x, y, s, size, more = {}) => svg.append(screen ? text(x, y + size * 0.36, s, size, { ...DIGIT, ...more }) : text(x, y, s, size, more));
  const soft = screen ? { fill: "#46606c" } : {}, string = screen ? { stroke: "#7f939c" } : {};
  const top = tab ? TAB_Y : 30, bottom = top + (tab ? tabH : 24);
  if (tab) [..."TAB"].forEach((c, i) => put(PAD / 2 - 3, TAB_Y + GAP * (1 + i * 1.5), c, 17, { "font-weight": 700, ...soft }));
  bars.forEach((bar, n) => {
    const x0 = PAD + BAR_W * n, beats = bar.chords.length, step = (BAR_W - 14) / beats;
    const at = (b, half) => x0 + 16 + step * (b + (half ? 0.5 : 0));
    // b 拍目のコード名に使える幅（次に変わる所まで）
    const space = (b) => {
      let k = 1;
      while (b + k < beats && bar.chords[b + k] === bar.chords[b]) k++;
      return step * k - 3;
    };
    let noW = screen ? String(bar.no).length * 8 : 0;
    if (space(0) - noW < 24) noW = 0; // 番号を並べるとコード名が読めなくなるほど狭い小節では、番号を省く
    if (tab) for (let i = 0; i < 6; i++) svg.append(line(x0, TAB_Y + GAP * i, x0 + BAR_W, TAB_Y + GAP * i, 0.7, string));
    svg.append(line(x0, top, x0, bottom, 1.8));
    if (!screen || noW) put(x0 + 2, screen ? NAME_Y : tab ? TAB_Y - (bar.notes ? 11 : 9) : 24, bar.no, screen ? 13 : 10, { "text-anchor": "start", ...soft });
    if (n === bars.length - 1) svg.append(line(x0 + BAR_W, top, x0 + BAR_W, bottom, 1.8));
    bar.chords.forEach((c, b) => {
      if (c !== prev || b === 0) {
        // 1 拍ごとに変わる所では、隣の名前に重ならない幅に縮める
        const s = name(c), size = tab ? 21 : 25, left = b ? 0 : noW, max = space(b) - left;
        const wide = s.length * size * 0.62;
        put(at(b) - 8 + left, tab ? NAME_Y : 42, s, size, { "text-anchor": "start", "font-weight": 700, class: "score-name",
          ...(wide > max ? { textLength: max, lengthAdjust: "spacingAndGlyphs" } : {}) });
      }
      if (!tab) svg.append(line(at(b), bottom + 1, at(b), bottom + 5, 1.6));
      prev = c;
    });
    if (!tab) return;
    for (let b = 0; b < beats; b++) put(at(b), bottom + beatY, b + 1, screen ? 14 : 12, soft);
    const y = (i) => TAB_Y + GAP * (5 - i);
    if (bar.notes) {
      // 画面用の least は、iPhone の幅（342px）に出したときに 12px になる大きさ
      svg.append(...leadNotes(bar.notes, { x: at, y, step, size: screen ? 19 : 13.5, least: screen ? 12 * rowW / 342 : 10, height: GAP - 1 }));
      return;
    }
    for (const s of strokes(pattern, beats)) {
      const shape = shapeOf(bar.chords[s.beat]);
      const x = at(s.beat, s.half);
      if (!shape) continue;
      for (const [i, f] of played(shape, s.up))
        svg.append(el("rect", { x: x - (f > 9 ? 8 : 4.5), y: y(i) - 6, width: f > 9 ? 16 : 9, height: 12, fill: "#fff" }), text(x, y(i) + 0.5, f, 13.5));
      // 矢印は手の動く向き（下向き = 太い弦から細い弦へ）
      const [a, z] = s.up ? [bottom + 28, bottom + 12] : [bottom + 12, bottom + 28], d = s.up ? 5 : -5;
      svg.append(line(x, a, x, z, 1.6), el("path", { d: `M${x - 4} ${z + d}L${x} ${z}L${x + 4} ${z + d}`, fill: "none", stroke: INK, "stroke-width": 1.6 }));
    }
  });
  return svg;
}

/** 画面用のリードの TAB 譜 1 段。1 つの音（同時に鳴らす数字）が <g class="tab-note" data-n="曲全体での番号"> になる */
export const tabRow = (bars, prev, { name, per }) =>
  row(bars.map((b) => ({ notes: [], ...b })), prev, { tab: true, name, per, screen: true });

const node = (tag, cls, content) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (typeof content === "string") e.textContent = content;
  else if (content) e.append(...content);
  return e;
};

/**
 * 印刷する紙面を作る。
 * info: { title, artist, facts, note, capo, tuning, bars: [{ no, chords, notes }] }  chords は画面に出している（カポを付けた）名前
 *       lead（真ならリードの注記にする）、guide（弾き方の説明）、boxes（false なら押さえ方の図を出さない）は省略できる
 * options: { tab, pattern, name(label), shapeOf(label) }
 */
export function score(info, options) {
  const { name, shapeOf } = options;
  // 曲の終わりの、音が消えた後の小節は印刷しない
  const last = info.bars.findLastIndex((b) => b.chords.some((c) => c !== "N"));
  if (last >= 0) info = { ...info, bars: info.bars.slice(0, last + 1) };
  const count = new Map();
  for (const b of info.bars) for (const c of b.chords) if (c !== "N") count.set(c, (count.get(c) ?? 0) + 1);
  const used = [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const boxes = (list) => info.boxes === false ? [] : [node("div", "score-boxes", list.map((c) =>
    node("figure", "", [node("figcaption", "score-name", name(c)), chordBox(shapeOf(c), name(c))])))];
  const about = info.lead ? "TAB 譜はコード進行に合わせて自動で作ったもので、原曲のフレーズではありません。" : "TAB 譜は基本のコード弾きの例で、原曲の演奏を写したものではありません。";

  const page = node("article", "score", [
    node("h1", "", info.title), ...(info.artist ? [node("p", "score-artist", info.artist)] : []),
    node("p", "score-facts", info.facts),
    ...(info.capo ? [node("p", "score-facts", `カポ ${info.capo}フレット。図と TAB 譜の数字は、カポのすぐ右を 1 と数えます。`)] : []),
    ...(info.tuning ? [node("p", "score-facts", "半音下げチューニング。全部の弦を半音ずつ低く合わせて弾きます。")] : []),
    node("p", "score-note", (info.note || "音声から自動で判定したコードです。") + (options.tab ? about : "")),
    ...(info.guide ? [node("p", "score-guide", info.guide)] : []),
    ...boxes(used.slice(0, 10)),
  ]);
  let prev = null;
  for (let i = 0; i < info.bars.length; i += BARS) {
    const part = info.bars.slice(i, i + BARS);
    page.append(row(part, prev, options));
    prev = part.at(-1).chords.at(-1);
  }
  if (used.length > 10 && info.boxes !== false) page.append(node("h2", "", "そのほかに出てくるコード"), ...boxes(used.slice(10)));
  return page;
}
