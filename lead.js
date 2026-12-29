// リードギターのフレーズを、コード進行に合わせて自動で作る（1 音ずつのフレーズ、2 音の和音、アルペジオ）。
// 原曲のフレーズではない。画面には触らない（tests/lead.test.mjs で検査する）。弦の並びは theory.js と同じ 6弦 → 1弦。
import { OPEN_STRINGS, TONES, parse, findBarre } from "./theory.js?v=351aa26c2be3";
import { plan, scaleOf } from "./electric.js?v=351aa26c2be3";

export const LEADS = ["phrase", "double", "arpeggio"];

const ABOVE = [0, 5, 10, 15, 19, 24]; // 各弦の開放音が、6弦の開放音より半音いくつ高いか
const pitch = (n) => ABOVE[n.string] + n.fret;
const mod = (n) => ((n % 12) + 12) % 12;
const smallest = (list, cost) => list.reduce((best, x) => (best === null || cost(x) < cost(best) - 1e-9 ? x : best), null);

/** first からの 4 フレットの中にある、コードの音（低い音から順）。degree はルートから半音いくつか */
function tonesOf(chord, first) {
  const { root, quality } = parse(chord);
  return OPEN_STRINGS.flatMap((open, string) => [0, 1, 2, 3].map((o) => (
    { string, fret: first + o, finger: o + 1, degree: mod(open + first + o - root) }
  ))).filter((n) => TONES[quality].includes(n.degree));
}

// 以下の 3 つは { first, spots, beats, shape } を返す。beats は 4 拍の型で、1 拍ごとに [鳴らす音の組, …]（2 つあれば後ろは裏拍）

function phrase(chord, busy, key) {
  const { first, notes } = scaleOf(key, chord);
  let pool = notes, hits = notes.filter((n) => n.hit);
  if (!hits.length) {
    hits = tonesOf(chord, first);
    pool = [...notes, ...hits].sort((x, y) => pitch(x) - pitch(y));
  }
  // a は形のまん中に近いコードの音。まん中から始まるので、a と b の両側にはいつも形の中の音がある
  const a = smallest(hits, (n) => Math.abs(pitch(n) - pitch({ string: 3, fret: first })));
  const from = (n) => pitch(n) - pitch(a), i = pool.indexOf(a);
  // b は a に近い別のコードの音。短 3 度と長 3 度は同じ近さとみなし、高い方を選ぶ
  const b = smallest(hits.filter((n) => from(n) % 12), (n) => (Math.abs(from(n)) === 4 ? 3 : Math.abs(from(n))) - (from(n) > 0 ? 0.5 : 0));
  let beats;
  if (b) {
    const j = pool.indexOf(b), up = Math.sign(j - i), between = pool.slice(Math.min(i, j) + 1, Math.max(i, j));
    const n = between[between.length >> 1], beyond = pool[j + up], behind = pool[i - up];
    if (n) beats = busy ? [[a], [b, n], [a], [behind, a]] : [[a], [b], [n], [a]];
    else beats = busy ? [[a], [b, beyond], [b], [a, behind]] : [[a], [b], [a], [b]];
  } else {
    // 使えるコードの音が 1 種類だけのときは、1 オクターブ飛ばずに、a のすぐ上と下の音を行き来する
    const [low, , high, higher] = pool.slice(i - 1);
    beats = busy ? [[a], [high, higher], [a], [low, a]] : [[a], [high], [a], [low]];
  }
  const used = new Set(beats.flat());
  return { first, spots: pool.filter((n) => used.has(n)), beats: beats.map((hits) => hits.map((n) => [n])), shape: null };
}

function double(chord, busy, key) {
  const { first } = scaleOf(key), tones = tonesOf(chord, first), character = TONES[parse(chord).quality][1];
  const pairs = tones.flatMap((x) => tones.filter((y) => y.string === x.string + 1 && y.degree !== x.degree).map((y) => [x, y]));
  // コードの性格を決める音があるもの → 2〜3弦に近いもの（同じなら細い方）→ 指を広げないもの
  const pair = smallest(pairs, ([x, y]) =>
    (x.degree === character || y.degree === character ? 0 : 100) + 10 * Math.abs(x.string - 3.1) + Math.abs(x.fret - y.fret));
  const frets = Array(6).fill(-1), fingers = Array(6).fill(0);
  for (const n of pair) [frets[n.string], fingers[n.string]] = [n.fret, n.finger];
  return { first, spots: pair, beats: (busy ? [1, 2, 1, 2] : [1, 1, 1, 1]).map((n) => Array(n).fill(pair)),
    shape: { frets, fingers, barre: findBarre({ frets, fingers }), partial: false } };
}

function arpeggio(shape, busy) {
  const spots = shape.frets.flatMap((fret, string) => (fret > 0 ? [{ string, fret, finger: shape.fingers[string] }] : []));
  const round = [...spots, ...spots.slice(1, -1).reverse()], at = (n) => [round[n % round.length]];
  return { first: Math.min(...spots.map((n) => n.fret)), spots, shape,
    beats: [0, 1, 2, 3].map((n) => (busy ? [at(2 * n), at(2 * n + 1)] : [at(n)])) };
}

/**
 * chords は拍ごとの名前（押さえる形）、bars は [{ start, end }]、key は押さえる形のキーか null。
 * kind は LEADS のどれか、busy は音を増やすか（1 拍に 2 音まで）。キーが必要なのに分からないときは null。
 * { notes: 曲全体の [{ beat, half, marks: [[string, fret], …] }], parts: Map（名前 → { first, spots, notes, shape }）}
 */
export function lead(chords, bars, key, { kind, busy = false }) {
  if (kind !== "arpeggio" && !scaleOf(key)) return null;
  const shapes = kind === "arpeggio" ? plan(chords, "small") : null, parts = new Map();
  for (const c of new Set(chords)) {
    if (c === "N") continue;
    const { first, spots, beats, shape } = shapes ? arpeggio(shapes.get(c), busy) : (kind === "double" ? double : phrase)(c, busy, key);
    parts.set(c, { first, shape, spots: spots.map(({ string, fret, finger }) => ({ string, fret, finger })),
      notes: beats.flatMap((hits, beat) => hits.map((hit, i) => ({ beat, half: i === 1, marks: hit.map((n) => [n.string, n.fret]) }))) });
  }
  // 小節の頭と、コードが変わった所で、フレーズの先頭に戻る
  const heads = new Set(bars.map((b) => b.start)), notes = [];
  let from = 0;
  chords.forEach((c, i) => {
    if (heads.has(i) || c !== chords[i - 1]) from = i;
    if (c !== "N") for (const n of parts.get(c).notes) if (n.beat === (i - from) % 4) notes.push({ ...n, beat: i });
  });
  return { notes, parts };
}
