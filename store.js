// 保存と読み出しの窓口。PC ではツール本体（app/server.py）に頼み、Web に置いたときは端末のブラウザの中（localStorage）に保存する。
// Web で使えるのは動画のコード（/api/videos）だけ。返す形はツール本体と同じ（tests/store.test.mjs で検査する）。

/** ツール本体なしで動いているか。PC の画面はいつも localhost で開く（server.py の page_url） */
export const WEB = globalThis.location?.hostname !== "localhost";

const failure = (status, message) => Object.assign(new Error(message), { status });

export async function api(method, path, body) {
  if (WEB) return onDevice(method, path, body);
  let r;
  try {
    r = await fetch(path, { method, body, headers: { "X-Guitar-Chords": "1" } });
  } catch {
    throw new Error("ツール本体につながりません。黒い画面を閉じた場合は、start.bat をもう一度開いてください。");
  }
  const data = await r.json();
  if (!r.ok) throw failure(r.status, data.message);
  return data;
}

/* ---------- 端末の中の保存。1 曲 1 キーで { id, updated: 保存した時刻（秒）, ...動画の内容 } ---------- */

const PREFIX = "guitar-chords:video:"; // GitHub Pages では、同じアカウントのほかのサイトと保存場所が共通なので、名前で見分ける

function onDevice(method, path, body) {
  const id = /^\/api\/videos\/([\w-]{11}|nico:(?:[a-z]{2})?\d{1,12})$/.exec(path)?.[1];
  if (method === "GET" && path === "/api/videos") return { videos: list() };
  if (method === "GET" && id) {
    const video = read(PREFIX + id);
    if (!video) throw failure(404, "保存された動画がありません。");
    delete video.updated;
    return video;
  }
  if (method === "PUT" && id) return write(id, body);
  throw failure(404, "見つかりません。");
}

/** ブラウザの設定で保存が禁止されていると、localStorage は触っただけで例外になる */
function storage() {
  let s = null;
  try { s = globalThis.localStorage; } catch { /* 下で知らせる */ }
  if (!s) throw new Error("ブラウザの設定で、この端末への保存が止められています。iPhone では「設定」の Safari で「すべての Cookie をブロック」をオフにし、この画面を開き直してください。");
  return s;
}

/** 保存した内容。ないか、壊れていれば null */
function read(key) {
  const text = storage().getItem(key);
  try {
    const video = JSON.parse(text);
    return key === PREFIX + video.id && valid(video) ? video : null;
  } catch {
    return null;
  }
}
const valid = (v) => Number.isFinite(v.updated) && typeof v.title === "string" && (typeof v.text === "string" || Array.isArray(v.analysis?.beats));

/** 動画の一覧。新しく保存した順 */
function list() {
  const s = storage();
  return Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k) => k.startsWith(PREFIX)).map(read).filter(Boolean)
    .sort((a, b) => b.updated - a.updated)
    .map(({ id, title, artist }) => ({ id, title, artist: artist ?? "" }));
}

function write(id, body) {
  let video = null;
  try { video = { ...JSON.parse(body), id, updated: Date.now() / 1000 }; } catch { /* 下で断る */ }
  if (!video || !valid(video)) throw failure(400, "保存する内容が正しくありません。");
  const s = storage();
  try {
    s.setItem(PREFIX + id, JSON.stringify(video));
  } catch {
    throw new Error("このブラウザに保存できる量を超えました。練習は続けられますが、画面を閉じると今回の変更は残りません。空きを作るには、ブラウザの設定でこのサイトのデータを消します（保存した曲もすべて消えます）。");
  }
  return { ok: true };
}
