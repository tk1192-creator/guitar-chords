// 利用者が入れたコードの文字を読み取り、叩いたタイミングから拍の時刻を作る。画面には触らない（tests/chordtext.test.mjs で検査する）。
import { NOTES, TONES, parse, usesFlats } from "./theory.js?v=351aa26c2be3";

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// 図を出せる 14 種類に当てはまらないものは、響きの近い種類に置きかえる
const SAME = { M7: "maj7", "△7": "maj7", "△": "maj7", M: "", maj: "", min: "m", min7: "m7", "-7": "m7", "-": "m", sus: "sus4", "+": "aug",
  "°": "dim", "°7": "dim7", "ø": "m7b5", "ø7": "m7b5", "m7-5": "m7b5", mmaj7: "mM7", mMaj7: "mM7" };
const NEAR = [
  [/^(7sus4|9sus4|sus4add9|sus47|7sus)$/, "sus4"], [/^(aug7|7aug|7\+5|7#5|\+7|M7\+5|maj7#5)$/, "aug"], [/^(M|maj)(9|11|13)$/, "maj7"], [/^(m|min)(9|11|13)$/, "m7"],
  [/^(m|min)(add|\+)(9|11|2|4)$/, "m"], [/^(add|\+)(9|11|2|4)$/, ""], [/^(2|5)$/, ""], [/^(69|6add9)$/, "6"], [/^m(69|6add9)$/, "m6"],
  [/^(9|11|13)([b#+-]\d+)*$/, "7"], [/^7([b#+-]\d+|add\d+)+$/, "7"], [/^(m-5|mb5)$/, "dim"],
];

/** 例: "B♭M7/D" → { chord: "A#maj7", exact: false }。コードとして読めなければ null。exact は、書いたとおりの響きの図が出るか */
export function readChord(word) {
  if (/^N\.?C\.?$/i.test(word)) return { chord: "N", exact: true };
  const m = /^([A-Ga-g])([#b]?)(.*)$/.exec(word);
  if (!m) return null;
  const root = LETTERS[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  let rest = m[3], exact = true;
  const bass = /^(.*?)(?:\/|on)([A-G][#b]?)$/.exec(rest);
  if (bass) [rest, exact] = [bass[1], false];
  rest = rest.replace(/\(([^)]*)\)/g, (_, s) => {
    if (!/^\d/.test(s)) return s; // m7(b5) は m7b5 と同じ
    exact = false;                // C7(9) の 9 のような飾りの音は省く
    return "";
  });
  let quality = Object.hasOwn(TONES, rest) ? rest : Object.hasOwn(SAME, rest) ? SAME[rest] : undefined;
  if (quality === undefined) {
    quality = NEAR.find(([re]) => re.test(rest))?.[1];
    exact = false;
  }
  return quality === undefined ? null : { chord: NOTES[(root + 12) % 12] + quality, exact };
}

const MAX_BEATS = 5000;

/**
 * 入れた文字を譜面にする。1 つのコードは chordBeats 拍。「|」で区切った行は、区切りの間が 1 小節。
 * 行の最後の ×2 は、その行のくり返し。日本語の言葉（Aメロ、歌詞）は読み飛ばす。
 * 返り値: { chords: 拍ごとのコード名, downbeats, steps: 書いたコードが始まる拍, notes: [置きかえの説明], errors: [読めなかった所] }
 */
export function readText(text, beatsPerBar = 4, chordBeats = beatsPerBar) {
  const chords = [], downbeats = [], steps = [], near = new Map(), errors = [];
  let filled = beatsPerBar; // いまの小節に入れた拍の数
  const add = (chord, beats) => {
    steps.push(chords.length);
    for (let i = 0; i < beats; i++) {
      if (filled >= beatsPerBar) filled = 0;
      downbeats.push(filled === 0);
      chords.push(chord);
      filled++;
    }
  };
  text.split(/\r?\n/).forEach((raw, n) => {
    // 全角の英数字や記号も、半角と同じに読む
    let line = raw.normalize("NFKC").replace(/♯/g, "#").replace(/♭/g, "b").replace(/[[\]【】「」『』,、→>・:]/g, " ");
    const rep = /\s*[x×✕*]\s*(\d{1,2})\s*回?\s*$/i.exec(line);
    if (rep) line = line.slice(0, rep.index);
    const times = rep ? Math.max(1, Number(rep[1])) : 1;
    const read = (part) => part.split(/\s+/).flatMap(function word(w) {
      if (!w || /^[-~=.]+$/.test(w) || /[\u3040-\u30ff\u3400-\u9fff]/.test(w)) return [];
      if (w === "%") return ["%"];
      const c = readChord(w) ?? readChord(w.replace(/^\(|\)$/g, ""));
      if (!c && /^[A-Ga-g][^-]*-[A-Ga-g]/.test(w)) return w.split("-").flatMap(word); // G-D-Em のような書き方
      if (!c) {
        errors.push(`${n + 1}行目の「${w}」`);
        return [];
      }
      if (!c.exact) near.set(w, c.chord);
      return [c.chord];
    });
    const barred = line.includes("|");
    const parts = (barred ? line.split("|") : [line]).map(read).filter((p) => p.length);
    for (const p of parts) if (barred && p.length > beatsPerBar) errors.push(`${n + 1}行目の「|」の間（コードは ${beatsPerBar}つまで）`);
    if (errors.length) return;
    for (let k = 0; k < times && chords.length <= MAX_BEATS; k++) {
      for (const p of parts) {
        if (barred) filled = beatsPerBar; // 「|」は必ず小節の頭
        p.forEach((c, i) => {
          // 割り切れないときは、前のコードを長くする（4 拍に 3 つなら 2・1・1）
          const beats = barred ? Math.floor(beatsPerBar / p.length) + (i < beatsPerBar % p.length ? 1 : 0) : chordBeats;
          add(c === "%" ? chords.at(-1) ?? "N" : c, beats);
        });
      }
    }
  });
  if (chords.length > MAX_BEATS) errors.push("長すぎます。くり返しの回数を減らしてください");
  return { chords, downbeats, steps, notes: [...near], errors };
}

/** 臨時記号の書き分け（B♭ か A♯ か）に使う、いちばん合うメジャーキー。コードがなければ null */
export function guessKey(chords) {
  const minor = (q) => /^(m|dim)/.test(q) && !q.startsWith("maj");
  const scale = { 0: false, 2: true, 4: true, 5: false, 7: false, 9: true, 11: true }; // 音階の何番目がマイナー系か
  let best = null, bestScore = 0;
  for (let k = 0; k < 12; k++) {
    let score = 0;
    for (const c of chords) {
      const p = parse(c);
      if (!p) continue;
      const d = (p.root - k + 12) % 12;
      if (scale[d] === minor(p.quality)) score += d === 0 ? 1.1 : 1; // 同点なら、主和音が多いキー
    }
    if (score > bestScore) [best, bestScore] = [NOTES[k], score];
  }
  return best;
}

/** ♭ で書くか。利用者が ♯ か ♭ を使っていれば多い方に合わせ、使っていなければキーから決める */
export function writesFlats(text, chords) {
  const count = (re) => (text.normalize("NFKC").match(re) ?? []).length;
  const d = count(/(?:^|[^A-Za-z/])[A-G][b♭]/g) - count(/(?:^|[^A-Za-z/])[A-G][#♯]/g);
  return d ? d > 0 : usesFlats(guessKey(chords));
}

/* ---------- 拍の時刻 ---------- */

const DEFAULT_BEAT = 0.6; // まだ 1 回しか叩いていないときの、仮の 1 拍の長さ（秒）

/** 叩いた所の並び [[拍の番号, 秒]] から、1 拍の長さを求める（最小二乗法。叩くときの手のぶれをならす） */
function beatLength(anchors) {
  if (anchors.length < 2) return DEFAULT_BEAT;
  const mean = (i) => anchors.reduce((s, a) => s + a[i], 0) / anchors.length;
  const b = mean(0), t = mean(1);
  let up = 0, down = 0;
  for (const [x, y] of anchors) [up, down] = [up + (x - b) * (y - t), down + (x - b) ** 2];
  return up / down;
}
const NEARBY = 32; // 叩いていない所は、近くの 32 回分の速さが続くとみなす

/** 拍の番号 → 秒。叩いた所の間は等間隔、その前後は近くの速さで延ばす */
export function timeOf(anchors, beat) {
  if (!anchors.length) return beat * DEFAULT_BEAT;
  const [first, last] = [anchors[0], anchors.at(-1)];
  if (beat <= first[0]) return first[1] - (first[0] - beat) * beatLength(anchors.slice(0, NEARBY));
  if (beat >= last[0]) return last[1] + (beat - last[0]) * beatLength(anchors.slice(-NEARBY));
  const k = anchors.findIndex((a) => a[0] > beat), [a, z] = [anchors[k - 1], anchors[k]];
  return a[1] + ((beat - a[0]) / (z[0] - a[0])) * (z[1] - a[1]);
}

/** 0〜count 拍の時刻。最後の 1 つは譜面の終わり */
export const timeline = (anchors, count) => Array.from({ length: count + 1 }, (_, i) => timeOf(anchors, i));

export const tempoOf = (anchors) => (anchors.length > 1 ? Math.round(60 / beatLength(anchors)) : null);

export const SURE = 4; // これだけ続けて叩くと、叩き忘れを見分けられる

/**
 * time 秒に叩いたのは、どのコードか。返り値は steps の番号。同じコードの 2 度叩きや、譜面の終わりより後は null。
 * session は今回叩いた所の並び、from は次に叩くはずの番号。叩き忘れたコードは、時刻から見当をつけて飛ばす。
 */
export function tapTarget(steps, session, from, time) {
  if (session.length && time - session.at(-1)[1] < 0.15) return null;
  if (from >= steps.length) return null;
  if (session.length < SURE) return from;
  const near = (k) => Math.abs(timeOf(session, steps[k]) - time);
  let k = from;
  while (k + 1 < steps.length && near(k + 1) < near(k)) k++;
  // 1 つ前（叩いたばかりのコード）の方が近ければ、2 度叩き
  return k === from && near(from - 1) < near(from) * 0.5 ? null : k;
}

/** 前に合わせたタイミングで見て、time 秒にいちばん近いコードの番号 */
export function nearestStep(steps, anchors, time) {
  const off = steps.map((s) => Math.abs(timeOf(anchors, s) - time));
  return off.indexOf(Math.min(...off));
}

/** 叩いた所を足す。そこから後ろの古い分は消す（叩いた所から合わせ直す） */
export const addAnchor = (anchors, beat, time) => [...anchors.filter((a) => a[0] < beat && a[1] < time), [beat, time]];

/** 全体を seconds 秒ずらす。動画の始まりより前には出さない */
export function shift(anchors, seconds) {
  const d = anchors.length ? Math.max(seconds, -anchors[0][1]) : 0;
  return anchors.map(([b, t]) => [b, Math.round((t + d) * 1000) / 1000]);
}
