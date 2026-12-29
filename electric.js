// エレキギターの弾き方（パワーコード、カッティング用の小さな形、ソロ用の音の場所）。
// 画面には触らない（tests/electric.test.mjs で検査する）。弦の並びは theory.js と同じ 6弦 → 1弦。
import { NOTES, OPEN_STRINGS, TONES, parse, findBarre } from "./theory.js?v=351aa26c2be3";

const X = null;

/* ---------- パワーコード ---------- */

export const POWER_TONES = { 5: [0, 7], dim5: [0, 6], aug5: [0, 8] };

/** パワーコードの名前。メジャーとマイナーの区別はなくなり、5 度が半音ずれるコードだけ別の形になる */
export function powerLabel(label) {
  const c = parse(label);
  return c ? NOTES[c.root] + (["dim", "dim7", "m7b5"].includes(c.quality) ? "dim5" : c.quality === "aug" ? "aug5" : "5") : label;
}

// ルートの弦から細い方へ 3 本。[フレット（ルートからの差）, 指]
const POWER = { 5: [[0, 2, 2], "134"], dim5: [[0, 1, 2], "123"], aug5: [[0, 3, 2], "143"] };

/* ---------- カッティング用の小さな形 ---------- */

// [ルートの弦の番号, 4弦 → 1弦のフレット（ルートからの差）, 指]
const SMALL = {
  "": [[3, [X, 0, 0, -2], "0341"], [5, [X, 1, 0, 0], "0211"], [4, [X, -1, 0, -1], "0132"]],
  m: [[3, [X, 0, -1, -2], "0321"], [5, [X, 0, 0, 0], "0111"], [4, [X, -1, 0, -2], "0231"]],
  7: [[2, [0, 2, 1, 2], "1324"], [5, [0, 1, 0, 0], "1211"], [3, [0, 0, 0, 1], "1112"], [4, [1, 2, 0, 2], "2314"]],
  m7: [[2, [0, 2, 1, 1], "1322"], [5, [0, 0, 0, 0], "1111"], [3, [0, 0, -1, 1], "2314"], [4, [0, 2, 0, 2], "1314"]],
  maj7: [[2, [0, 2, 2, 2], "1333"], [5, [1, 1, 0, 0], "2311"], [3, [0, 0, 0, 2], "1114"], [4, [1, 3, 0, 2], "2413"]],
  sus4: [[3, [X, 0, 1, -2], "0341"], [5, [X, 2, 0, 0], "0311"], [4, [X, -1, 0, 0], "0134"]],
  sus2: [[3, [X, 0, -2, -2], "0311"], [5, [X, -1, 0, 0], "0134"]],
  6: [[2, [0, 2, 0, 2], "1314"], [5, [-1, 1, 0, 0], "1322"], [3, [0, 0, 0, 0], "1111"], [4, [1, 1, 0, 2], "2314"]],
  m6: [[2, [0, 2, 0, 1], "1312"], [5, [-1, 0, 0, 0], "1333"], [3, [0, 0, -1, 0], "2314"]],
  mM7: [[2, [0, 2, 2, 1], "1342"], [5, [1, 0, 0, 0], "2111"], [3, [0, 0, -1, 2], "2314"]],
  dim: [[3, [X, 0, -1, -3], "0431"], [5, [X, 0, -1, 0], "0213"], [4, [X, -2, 0, -2], "0131"]],
  dim7: [[2, [0, 1, 0, 1], "1324"], [3, [-1, 0, -1, 0], "1324"]],
  m7b5: [[2, [0, 1, 1, 1], "1234"], [5, [0, 0, -1, 0], "2314"], [3, [-1, 0, -1, 1], "1214"], [4, [0, 2, 0, 1], "1312"]],
  aug: [[3, [X, 0, 0, -1], "0231"], [5, [X, 1, 1, 0], "0231"], [4, [X, 0, 0, -1], "0231"]],
};

/* ---------- 曲に合わせて場所を選ぶ ---------- */

const mod = (n) => ((n % 12) + 12) % 12;

function powerForms(label) {
  const { root, quality } = parse(label), [offsets, fingers] = POWER[quality];
  return [0, 1].map((string) => {
    const r = mod(root - OPEN_STRINGS[string]), frets = Array(6).fill(-1), used = Array(6).fill(0);
    offsets.forEach((o, i) => {
      frets[string + i] = r + o;
      used[string + i] = r + o ? Number(fingers[i]) - (r ? 0 : 1) : 0;
    });
    // 開放弦を使う形も、手は 1 フレットのあたりにある
    return { frets, fingers: used, at: Math.max(1, r), cost: 0.15 * r };
  });
}

function smallForms(label) {
  const { root, quality } = parse(label);
  return SMALL[quality].flatMap(([string, offsets, fingers]) => {
    const used = [0, 0, ...[...fingers].map(Number)], low = Math.min(...offsets.filter((o) => o !== X));
    let r = mod(root - OPEN_STRINGS[string]);
    if (r + low < 1) r += 12; // 音をすぐ切れるように、開放弦は使わない
    return [r, r + 12].filter((f) => f + Math.max(...offsets) <= 15).map((f) => ({
      frets: [-1, -1, ...offsets.map((o) => (o === X ? -1 : f + o))], fingers: used, at: f + low,
      cost: 0.15 * Math.abs(f + low - 5) + 0.2 * new Set(used).size,
    }));
  });
}

/**
 * 曲に出てくるコードの押さえ方を、手の移動が少なくなるように選ぶ。同じコードは、いつも同じ場所にする（覚えやすいように）。
 * chords は拍ごとの名前、style は "power" か "small"。Map（名前 → 押さえ方）を返す
 */
export function plan(chords, style) {
  const order = chords.filter((c, i) => c !== "N" && c !== chords[i - 1]);
  const names = [...new Set(order)], forms = names.map(style === "power" ? powerForms : smallForms);
  // 隣り合うコードの組と回数
  const near = names.map(() => new Map()), index = new Map(names.map((c, i) => [c, i])), times = names.map(() => 0);
  order.forEach((c, i) => {
    const a = index.get(c), b = index.get(order[i - 1]);
    times[a]++;
    if (b === undefined || a === b) return;
    near[a].set(b, (near[a].get(b) ?? 0) + 1);
    near[b].set(a, (near[b].get(a) ?? 0) + 1);
  });
  const smallest = (list, cost) => list.reduce((best, f) => (cost(f) < cost(best) - 1e-9 ? f : best));
  const moving = (a, f, now) => [...near[a]].reduce((sum, [b, n]) => sum + n * Math.abs(f.at - now[b].at), 0);

  let best = null, bestCost = Infinity;
  for (let center = 1; center <= 10; center++) {
    // このあたりの形から始めて、良くならなくなるまで 1 つずつ選び直す
    const now = forms.map((list) => smallest(list, (f) => Math.abs(f.at - center)));
    for (let round = 0, changed = true; changed && round < 20; round++) {
      changed = false;
      forms.forEach((list, a) => {
        const f = smallest([now[a], ...list], (g) => moving(a, g, now) + times[a] * g.cost);
        if (f !== now[a]) [now[a], changed] = [f, true];
      });
    }
    const cost = now.reduce((sum, f, a) => sum + moving(a, f, now) / 2 + times[a] * f.cost, 0);
    if (cost < bestCost - 1e-9) [best, bestCost] = [now, cost];
  }
  return new Map(names.map((c, i) => {
    const { frets, fingers } = best[i];
    return [c, { frets, fingers, barre: findBarre({ frets, fingers }), partial: false }];
  }));
}

/* ---------- ソロ ---------- */

// マイナー・ペンタトニックの基本の形（6弦 → 1弦）。人さし指のフレットからの差
const BOX = [[0, 3], [0, 2], [0, 2], [0, 2], [0, 3], [0, 3]];

/**
 * キーに合う音の場所。{ first: 人さし指のフレット, notes: [{ string, fret, finger, home, hit }] }
 * home は曲の中心の音、hit はコード chord に入っている音。メジャーのキーは、同じ音を使うマイナー（C なら Am）の場所になる
 */
export function scaleOf(key, chord = "N") {
  const k = key && parse(key);
  if (!k) return null;
  const minor = /^(m(?!aj)|dim)/.test(k.quality) ? k.root : k.root + 9;
  const first = mod(minor - OPEN_STRINGS[0]) || 12, c = parse(chord);
  return { first, notes: BOX.flatMap((frets, string) => frets.map((o) => {
    const fret = first + o, note = mod(OPEN_STRINGS[string] + fret);
    return { string, fret, finger: o + 1, home: note === k.root, hit: Boolean(c) && TONES[c.quality].includes(mod(note - c.root)) };
  })) };
}
