// 検索欄に貼られた動画の URL を見分ける。通信はしない（tests/links.test.mjs で検査する）。
// 動画の ID は、YouTube なら 11 文字、ニコニコ動画なら "nico:sm9" の形にする。

const YOUTUBE = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"];
const NICO = ["nicovideo.jp", "www.nicovideo.jp", "sp.nicovideo.jp", "embed.nicovideo.jp", "nico.ms"];
const SONGLE = ["songle.jp", "www.songle.jp"];

export const isNico = (id) => id.startsWith("nico:");
export const siteOf = (id) => (isNico(id) ? "ニコニコ動画" : "YouTube");
export const pageOf = (id) => (isNico(id) ? `https://www.nicovideo.jp/watch/${id.slice(5)}` : `https://www.youtube.com/watch?v=${id}`);
export const embedOf = (id) => (isNico(id) ? `https://embed.nicovideo.jp/watch/${id.slice(5)}` : `https://www.youtube.com/embed/${id}`);

const NOT_VIDEO = { error: "動画の URL ではないようです。聴きたい動画を開いて、その URL を貼ってください。" };

/**
 * 曲名など URL でないものは null。動画なら { id, songle }（songle は Songle の曲のページだったか）、使えない URL は { error }
 */
export function parseLink(text) {
  const s = text.trim();
  if (/\s/.test(s) || !/^(https?:\/\/|([a-z]+\.)?(youtu(be\.com|\.be)|nicovideo\.jp|nico\.ms|songle\.jp)\/)/i.test(s)) return null;
  let u;
  try {
    u = new URL(/^https?:/i.test(s) ? s : `https://${s}`);
  } catch {
    return { error: "URL の形が正しくありません。もう一度コピーして貼ってください。" };
  }
  if (SONGLE.includes(u.hostname)) return parseSongle(u);
  const parts = u.pathname.split("/").filter(Boolean);
  if (YOUTUBE.includes(u.hostname)) {
    const id = u.hostname.endsWith("youtu.be") ? parts[0]
      : parts[0] === "watch" ? u.searchParams.get("v")
      : ["shorts", "live", "embed", "v"].includes(parts[0]) ? parts[1] : null;
    return /^[\w-]{11}$/.test(id ?? "") ? { id, songle: false } : NOT_VIDEO;
  }
  if (NICO.includes(u.hostname)) {
    const id = u.hostname === "nico.ms" ? parts[0] : parts[0] === "watch" ? parts[1] : null;
    return /^([a-z]{2})?\d{1,12}$/.test(id ?? "") ? { id: `nico:${id}`, songle: false } : NOT_VIDEO;
  }
  return { error: "この URL には対応していません。YouTube、ニコニコ動画、Songle の曲のページの URL か、曲名を入れてください。" };
}

/** Songle の曲のページは songle.jp/songs/ の後ろに、元の動画の URL が入っている */
function parseSongle(u) {
  const page = { error: "Songle の曲のページの URL ではないようです。Songle で曲を開き、アドレス欄の URL をそのままコピーして貼ってください。" };
  if (!u.pathname.startsWith("/songs/")) return page;
  const rest = u.pathname.slice(7);
  let from;
  try {
    from = new URL(`https://${decodeURIComponent(/%2f/i.test(rest) ? rest : rest + u.search).replace(/^https?:\/\//, "")}`);
  } catch {
    return page;
  }
  if (!from.hostname.includes(".") || /^[\d.]+$/.test(from.hostname)) return page; // 番号だけの URL は、元の動画が分からない
  const video = parseLink(from.href);
  return video?.id ? { ...video, songle: true }
    : { error: `この曲の元は ${from.hostname} です。ここで流せるのは YouTube とニコニコ動画の曲だけです。曲名で探すと、同じ曲の動画が見つかることがあります。` };
}
