// 産総研の音楽解析サービス Songle から、解析済みのコードと拍を受け取る（公式の REST API。非商用、出典の表示が条件）。
// 送るのは、動画の URL か、探す言葉だけ。https://widget.songle.jp/docs/rest-api/
import { readChord, guessKey } from "./chordtext.js?v=351aa26c2be3";
import { parseLink, isNico, pageOf } from "./links.js?v=351aa26c2be3";

async function get(path, params) {
  let r;
  try {
    r = await fetch(`https://widget.songle.jp/api/v1/${path}.json?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error("Songle につながりません。インターネットの接続を確かめるか、時間をおいて試してください。");
  }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Songle が応答していません。時間をおいて試してください。");
  return r.json();
}

const plain = (s) => (s ?? "").normalize("NFKC").toLowerCase();

/** Songle の検索結果から、ここで流せる動画（YouTube とニコニコ動画）だけを { id, title, artist, duration } にして、合いそうな順に並べる */
export function pickVideos(songs, q) {
  const words = plain(q).split(/\s+/).filter(Boolean), found = new Map();
  for (const s of songs) {
    const id = parseLink(s.permalink ?? "")?.id;
    if (!id || found.has(id)) continue;
    const title = s.title ?? "", artist = s.artist?.name ?? "", all = plain(`${title} ${artist}`);
    if (!words.every((w) => all.includes(w))) continue;
    // 曲名そのものの動画を先に、カバーやカラオケは後に。同じなら、速さを変えられる YouTube を先に
    const rank = (words.some((w) => plain(title) === w) || plain(title) === plain(q) ? 0 : 2) + (/cover|カバー|カラオケ|歌ってみた|弾いてみた/i.test(all) ? 1 : 0) + (isNico(id) ? 0.5 : 0);
    found.set(id, { id, title, artist, duration: s.duration / 1000, rank });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank);
}

/** 曲名と歌手名を続けて入れると Songle の検索では見つかりにくいので、言葉ごとにも探す */
export async function findVideos(q) {
  const words = q.trim().split(/\s+/);
  const asks = [...new Set([q.trim(), ...(words.length > 1 ? words.slice(0, 3) : [])])];
  const lists = await Promise.all(asks.map((w) => get("songs/search", { q: w })));
  return pickVideos(lists.flatMap((l) => l ?? []), q);
}

/** 拍とコード（どちらも時刻はミリ秒）を、音声ファイルを解析したときと同じ形にする。拍がなければ null */
export function toAnalysis(beats, chords, duration) {
  const list = [];
  for (const b of beats) if (!list.length || b.start - list.at(-1).start > 100) list.push(b);
  if (list.length < 8) return null;
  const middle = (a) => a.toSorted((x, y) => x - y)[a.length >> 1];
  const step = middle(list.slice(1).map((b, i) => b.start - list[i].start));
  const beatsPerBar = middle(list.map((b) => b.count));
  const times = list.map((b) => b.start), heads = list.map((b) => b.position === 1);
  // 拍の前後にもコードがあれば、同じ速さの拍を足す
  const sounding = chords.filter((c) => c.name !== "N");
  const from = sounding[0]?.start ?? 0, to = sounding.length ? sounding.at(-1).start + sounding.at(-1).duration : 0;
  for (let p = list[0].position - 1; times[0] - step >= Math.max(0, from - step / 2); p--) {
    times.unshift(times[0] - step);
    heads.unshift((((p - 1) % beatsPerBar) + beatsPerBar) % beatsPerBar === 0);
  }
  for (let p = list.at(-1).position; times.at(-1) + step < to - step / 2; p++) {
    times.push(times.at(-1) + step);
    heads.push(p % beatsPerBar === 0);
  }
  let k = 0;
  const names = times.map((t, i) => {
    // 拍の中で、いちばん長く鳴っているコード
    const end = times[i + 1] ?? t + step;
    while (k < chords.length && chords[k].start + chords[k].duration <= t) k++;
    let best = "N", longest = 0;
    for (let j = k; j < chords.length && chords[j].start < end; j++) {
      const part = Math.min(end, chords[j].start + chords[j].duration) - Math.max(t, chords[j].start);
      if (part > longest) [best, longest] = [chords[j].name, part];
    }
    return best === "N" ? "N" : readChord(best)?.chord ?? "N";
  });
  return { beats: times.map((t) => Math.round(t) / 1000), chords: names, downbeats: heads, duration: duration / 1000,
    beatsPerBar, tempo: Math.round(60000 / step), key: guessKey(names) };
}

/** 動画の解析結果 { title, artist, songle: 出典の URL, analysis }。登録されていなければ null */
export async function lookUp(id) {
  const url = pageOf(id).slice(8); // https:// は付けない
  const [song, beat, chord] = await Promise.all(["song", "song/beat", "song/chord"].map((p) => get(p, { url })));
  const analysis = song && beat && chord && toAnalysis(beat.beats, chord.chords, song.duration);
  const short = (x) => [...(x ?? "")].slice(0, 200).join(""); // 保存できる長さ
  return analysis ? { title: short(song.title), artist: short(song.artist?.name), songle: song.url, analysis } : null;
}
