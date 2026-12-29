// コード名の移調・簡略化と、ギターの押さえ方。画面には触らない（tests/theory.test.mjs で検査する）。
// 弦の並びはすべて 6弦（太い）→ 1弦（細い）。フレット -1 は「弾かない」、0 は開放弦。
// 指は 1=人さし指 2=中指 3=薬指 4=小指、0=押さえない。

export const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
export const OPEN_STRINGS = [4, 9, 2, 7, 11, 4];
export const FINGERS = ["", "人さし指", "中指", "薬指", "小指"];

export const TONES = {
  "": [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
  sus4: [0, 5, 7], sus2: [0, 2, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], mM7: [0, 3, 7, 11],
  dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8],
};
// 数字だけの名前（6 や 7）は Object.keys だと先頭に来てしまうため、並びを明示する
export const QUALITIES = ["", "m", "7", "m7", "maj7", "sus4", "sus2", "6", "m6", "mM7", "dim", "dim7", "m7b5", "aug"];

const EASY = { 7: "", maj7: "", 6: "", sus4: "", sus2: "", m7: "m", m6: "m", mM7: "m", dim7: "dim", m7b5: "dim" };

export function parse(label) {
  if (label === "N") return null;
  const n = label[1] === "#" ? 2 : 1;
  return { root: NOTES.indexOf(label.slice(0, n)), quality: label.slice(n) };
}

export function transpose(label, semitones) {
  const c = parse(label);
  return c ? NOTES[(((c.root + semitones) % 12) + 12) % 12] + c.quality : label;
}

export function simplify(label) {
  const c = parse(label);
  return c ? NOTES[c.root] + (EASY[c.quality] ?? c.quality) : label;
}

// ♭ 系のキーでは B♭、それ以外では A♯ のように書き分ける
export function usesFlats(key) {
  const c = key && parse(key);
  if (!c) return false;
  return [5, 10, 3, 8, 1].includes((c.root + (c.quality === "m" ? 3 : 0)) % 12);
}

export function display(label, flats = false) {
  const c = parse(label);
  if (!c) return "N.C.";
  const root = flats ? FLATS[c.root] : NOTES[c.root].replace("#", "♯");
  return root + ({ dim5: "(♭5)", aug5: "(♯5)" }[c.quality] ?? c.quality.replace("b5", "♭5")); // 前の 2 つはパワーコード（electric.js）
}

// 開放弦を使う、覚えておきたい基本の形
const OPEN = {
  C: ["x32010", "032010"], C7: ["x32310", "032410"], Cmaj7: ["x32000", "032000"], C6: ["x32210", "042310"],
  D: ["xx0232", "000132"], Dm: ["xx0231", "000231"], D7: ["xx0212", "000213"], Dmaj7: ["xx0222", "000123"],
  Dm7: ["xx0211", "000211"], Dsus4: ["xx0233", "000134"], Dsus2: ["xx0230", "000130"],
  D6: ["xx0202", "000102"], Dm6: ["xx0201", "000201"],
  E: ["022100", "023100"], Em: ["022000", "023000"], E7: ["020100", "020100"], Em7: ["020000", "020000"],
  Emaj7: ["021100", "031200"], E6: ["022120", "023140"], Em6: ["022020", "012030"],
  Esus4: ["022200", "012300"], EmM7: ["021000", "021000"],
  A: ["x02220", "001230"], Am: ["x02210", "002310"], A7: ["x02020", "002030"], Amaj7: ["x02120", "002130"],
  Am7: ["x02010", "002010"], Asus4: ["x02230", "001240"], Asus2: ["x02200", "001200"],
  A6: ["x02222", "001111"], Am6: ["x02212", "002314"], AmM7: ["x02110", "003120"],
  G: ["320003", "210003"], G7: ["320001", "320001"], Gmaj7: ["320002", "320001"], G6: ["320000", "210000"],
  Gsus4: ["330013", "230014"],
  B7: ["x21202", "021304"], Bm7: ["x20202", "010203"], Bm7b5: ["x20201", "020301"], Fmaj7: ["xx3210", "003210"],
};

// どの高さにもずらせる形。[ルートの弦の開放音, フレット（ルートからの差）, 指]
const X = null;
const MOVABLE = {
  "": [[4, [0, 2, 2, 1, 0, 0], "134211"], [9, [X, 0, 2, 2, 2, 0], "012341"]],
  m: [[4, [0, 2, 2, 0, 0, 0], "134111"], [9, [X, 0, 2, 2, 1, 0], "013421"]],
  7: [[4, [0, 2, 0, 1, 0, 0], "131211"], [9, [X, 0, 2, 0, 2, 0], "013141"]],
  m7: [[4, [0, 2, 0, 0, 0, 0], "131111"], [9, [X, 0, 2, 0, 1, 0], "013121"]],
  maj7: [[4, [0, X, 1, 1, 0, X], "103420"], [9, [X, 0, 2, 1, 2, 0], "013241"]],
  sus4: [[4, [0, 2, 2, 2, 0, 0], "123411"], [9, [X, 0, 2, 2, 3, 0], "012341"]],
  sus2: [[9, [X, 0, 2, 2, 0, 0], "013411"]],
  6: [[4, [0, X, -1, 1, 0, X], "201430"], [9, [X, 0, 2, 2, 2, 2], "013333"]],
  m6: [[4, [0, X, -1, 0, 0, X], "201330"], [9, [X, 0, 2, X, 1, 2], "013024"]],
  mM7: [[9, [X, 0, 2, 1, 1, 0], "014231"], [2, [X, X, 0, 2, 2, 1], "001342"]],
  dim: [[9, [X, 0, 1, 2, 1, X], "012430"], [2, [X, X, 0, 1, 3, 1], "001243"]],
  dim7: [[2, [X, X, 0, 1, 0, 1], "001324"]],
  m7b5: [[9, [X, 0, 1, 0, 1, X], "013240"], [2, [X, X, 0, 1, 1, 1], "001234"]],
  aug: [[4, [X, X, 2, 1, 1, 0], "004231"], [2, [X, X, 0, 3, 3, 2], "001342"]],
};
// 「やさしいコード」のときは、太い弦を省いて 1〜4弦だけで押さえる
const MOVABLE_EASY = {
  "": [[4, [X, X, 2, 1, 0, 0], "003211"], [9, [X, X, 2, 2, 2, 0], "002341"]],
  m: [[4, [X, X, 2, 0, 0, 0], "003111"], [9, [X, X, 2, 2, 1, 0], "003421"]],
};

const digits = (s) => [...s].map((c) => (c === "x" ? -1 : Number(c)));

function place([open, offsets, fingers], root) {
  const r = (((root - open) % 12) + 12) % 12;
  const frets = offsets.map((o) => (o === null ? -1 : r + o));
  if (offsets.some((o) => o !== null && r + o < 0)) return null;
  const f = digits(fingers).map((n, i) => (frets[i] <= 0 ? 0 : r === 0 ? n - 1 : n));
  return { frets, fingers: f };
}

const top = (s) => Math.max(...s.frets);

/** 押さえ方 { frets, fingers, barre: {fret, from, to, finger} | null, partial }。コードなしは null */
export function fingering(label, easy = false) {
  const c = parse(label);
  if (!c) return null;
  const open = OPEN[label];
  let shape, partial = false;
  if (open) {
    shape = { frets: digits(open[0]), fingers: digits(open[1]) };
  } else {
    partial = Boolean(easy && MOVABLE_EASY[c.quality]);
    const forms = (partial ? MOVABLE_EASY : MOVABLE)[c.quality];
    shape = forms.map((f) => place(f, c.root)).filter(Boolean).sort((a, b) => top(a) - top(b))[0];
  }
  return { ...shape, barre: findBarre(shape), partial };
}

// 同じ指で同じフレットの 2 本以上を押さえるのがバレー（セーハ）。from は 6弦側、to は 1弦側の番号（配列の位置）
export function findBarre({ frets, fingers }) {
  for (let n = 1; n <= 4; n++) {
    const at = fingers.flatMap((f, i) => (f === n ? [i] : []));
    if (at.length > 1) return { finger: n, fret: frets[at[0]], from: at[0], to: at.at(-1) };
  }
  return null;
}

/** 初心者にとっての押さえにくさの目安 */
export function difficulty(label, easy = false) {
  const s = fingering(label, easy);
  if (!s) return 0;
  const width = s.barre ? s.barre.to - s.barre.from + 1 : 0;
  const count = new Set(s.fingers.filter(Boolean)).size;
  return (width >= 5 ? 4 : width >= 3 ? 2 : width ? 1 : 0) + (count > 3 ? 1 : 0) + (top(s) > 4 ? 1 : 0);
}

/** 押さえやすさの合計が最もよいカポの位置（0〜7）。差が小さければ低い位置を選ぶ */
export function suggestCapo(chords, easy = false) {
  let best = 0, bestCost = Infinity;
  for (let capo = 0; capo <= 7; capo++) {
    let cost = capo * 0.08 * chords.length;
    for (const c of chords) {
      const s = transpose(c, -capo);
      cost += difficulty(easy ? simplify(s) : s, easy);
    }
    if (cost < bestCost - 1e-9) [best, bestCost] = [capo, cost];
  }
  return best;
}
