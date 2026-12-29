// 指板の図。上が 1弦（細い）、左がヘッド側。日本のコードブックや TAB 譜と同じ向き。
import { FINGERS } from "./theory.js?v=351aa26c2be3";

const NS = "http://www.w3.org/2000/svg";
const LEFT = 104, FRET_W = 104, GAP = 34, TOP = 20, COUNT = 5;
const WIDTH = LEFT + FRET_W * COUNT + 6, BOTTOM = TOP + GAP * 5;

export function svgEl(name, attrs, text) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// 図に出す最初のフレット。4 フレットまでに収まる形は、いつもヘッド側から描く
const firstFret = (s) => (Math.max(...s.frets) <= COUNT ? 1 : Math.min(...s.frets.filter((f) => f > 0)));

const DOT = { fill: "#f4f1e8", stroke: "#17262e", "stroke-width": 2 };
const HIT = { fill: "#c0321b", stroke: "#fff", "stroke-width": 3 };

/** 何も押さえていない指板。{ svg, x(フレット), y(弦), text } を返す。i は 6弦→1弦の並び */
function board(first, aria, frets) {
  const svg = svgEl("svg", { class: "neck", viewBox: `0 0 ${WIDTH} ${BOTTOM + 42}`, role: "img", preserveAspectRatio: "xMinYMid meet",
    "aria-label": aria });
  const y = (i) => TOP + GAP * (5 - i);
  const x = (f) => LEFT + FRET_W * (f - first + 0.5);
  const text = (tx, ty, s, size, fill, more = {}) =>
    svg.append(svgEl("text", { x: tx, y: ty, "font-size": size, fill, "text-anchor": "middle", "dominant-baseline": "central", ...more }, s));

  svg.append(svgEl("rect", { x: LEFT, y: TOP - 14, width: FRET_W * COUNT, height: GAP * 5 + 28, fill: "#4b2e27" }));
  for (let f = first; f < first + COUNT; f++) {
    if ([3, 5, 7, 9, 15].includes(f)) svg.append(svgEl("circle", { cx: x(f), cy: TOP + GAP * 2.5, r: 8, fill: "#a58f83" }));
    if (f === 12) for (const k of [1.5, 3.5]) svg.append(svgEl("circle", { cx: x(f), cy: TOP + GAP * k, r: 8, fill: "#a58f83" }));
    const bx = LEFT + FRET_W * (f - first + 1);
    svg.append(svgEl("line", { x1: bx, x2: bx, y1: TOP - 14, y2: BOTTOM + 14, stroke: "#b9b4aa", "stroke-width": 4 }));
    text(x(f), BOTTOM + 30, first > 1 && f === first ? `${f}フレット` : f, first > 1 && f === first ? 19 : 17, "#17262e", first > 1 && f === first ? { "font-weight": 700 } : {});
  }
  // ナット（ヘッド側の端）。途中から描くときは細い線にする
  svg.append(svgEl("rect", { x: LEFT - 8, y: TOP - 14, width: first === 1 ? 10 : 3, height: GAP * 5 + 28, fill: first === 1 ? "#f4f1e8" : "#b9b4aa", stroke: "#17262e", "stroke-width": first === 1 ? 1 : 0 }));
  for (let i = 0; i < 6; i++) {
    const muted = frets?.[i] < 0;
    svg.append(svgEl("line", { x1: LEFT - 6, x2: WIDTH - 6, y1: y(i), y2: y(i), stroke: muted ? "#85695f" : "#e4dccb", "stroke-width": 1.4 + (5 - i) * 0.75 }));
    text(30, y(i), `${6 - i}弦`, 18, "#17262e");
    if (muted) for (const d of [-1, 1]) svg.append(svgEl("line", { x1: 71, x2: 85, y1: y(i) - 7 * d, y2: y(i) + 7 * d, stroke: "#17262e", "stroke-width": 3 }));
    if (frets?.[i] === 0) svg.append(svgEl("circle", { cx: 78, cy: y(i), r: 8, fill: "none", stroke: "#17262e", "stroke-width": 3 }));
  }
  return { svg, x, y, text };
}

/** ソロで使う音の場所（electric.js の scaleOf）。赤はいまのコードに入っている音、四角は曲の中心の音 */
export function scaleNeck(scale, label) {
  const { svg, x, y, text } = board(scale.first, label);
  for (const n of scale.notes) {
    const cx = x(n.fret), cy = y(n.string), color = n.hit ? HIT : DOT;
    svg.append(n.home ? svgEl("rect", { x: cx - 15.5, y: cy - 15.5, width: 31, height: 31, rx: 4, ...color }) : svgEl("circle", { cx, cy, r: 15.5, ...color }));
    text(cx, cy + 1, n.finger, 21, n.hit ? "#fff" : "#17262e", { "font-weight": 700 });
  }
  return svg;
}

/** リードで使う場所（lead.js の parts）。赤は now（いま弾いている [弦, フレット]）、数字は指。part がなければ空の指板 */
export function leadNeck(part, now, label) {
  if (!part) return neck(null);
  const { svg, x, y, text } = board(part.first, label), b = part.shape?.barre;
  if (b) svg.append(svgEl("rect", { x: x(b.fret) - 15, y: y(b.to) - 15, width: 30, height: y(b.from) - y(b.to) + 30, rx: 15, ...DOT }));
  for (const { string, fret, finger } of part.spots) {
    const on = now?.some(([s, f]) => s === string && f === fret);
    svg.append(svgEl("circle", { cx: x(fret), cy: y(string), r: on ? 17 : 15.5, ...(on ? HIT : DOT) }));
    text(x(fret), y(string) + 1, finger, 21, on ? "#fff" : "#17262e", { "font-weight": 700 });
  }
  return svg;
}

export function neck(shape, label = "") {
  const { svg, x, y, text } = board(shape ? firstFret(shape) : 1, shape ? `${label} の押さえ方。${describe(shape)}` : "押さえる場所はありません", shape?.frets);
  if (!shape) return svg;
  const b = shape.barre;
  if (b) {
    svg.append(svgEl("rect", { x: x(b.fret) - 15, y: y(b.to) - 15, width: 30, height: y(b.from) - y(b.to) + 30, rx: 15, ...DOT }));
    text(x(b.fret), (y(b.from) + y(b.to)) / 2, b.finger, 21, "#17262e", { "font-weight": 700 });
  }
  shape.frets.forEach((f, i) => {
    if (f <= 0 || (b && shape.fingers[i] === b.finger)) return;
    svg.append(svgEl("circle", { cx: x(f), cy: y(i), r: 15.5, ...DOT }));
    text(x(f), y(i) + 1, shape.fingers[i], 21, "#17262e", { "font-weight": 700 });
  });
  return svg;
}

/** 例: 人さし指 2弦の1フレット、中指 4弦の2フレット */
export function describe(shape) {
  const parts = [];
  for (let n = 1; n <= 4; n++) {
    const at = shape.fingers.flatMap((f, i) => (f === n ? [i] : []));
    if (!at.length) continue;
    const strings = at.length > 1 ? `${6 - at.at(-1)}〜${6 - at[0]}弦` : `${6 - at[0]}弦`;
    parts.push(`${FINGERS[n]} ${strings}の${shape.frets[at[0]]}フレット${at.length > 1 ? "をまとめて" : ""}`);
  }
  return parts.join("、") + (shape.partial ? "（細い4本だけ鳴らす簡単な形）" : "");
}
