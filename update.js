// 新しい版が出ていないかを調べ、「更新」が押されたら切り替える。
// 版の印は index.html の meta にある。PC 版は server.py が、Web 版は tools/build_web.py が、画面のファイルの中身から作って入れる
import { WEB, api } from "./store.js?v=351aa26c2be3";

export const versionIn = (html) => /<meta name="version" content="(\w+)">/.exec(html)?.[1] ?? "";
const mine = globalThis.document?.querySelector('meta[name="version"]')?.content ?? ""; // いま開いている画面の版

/** いま置いてある画面の版。cache は、端末に残っている控えの使い方（fetch の指定） */
async function placed(cache) {
  const r = await fetch(location.pathname, { cache });
  if (!r.ok) throw new Error("新しい画面を受け取れませんでした。");
  return versionIn(await r.text());
}
const toolIsOld = async () => !WEB && !(await api("GET", "/api/ping")).latest; // PC 版だけ。プログラムの本体が古いまま動いているか

/** 新しい版があれば、その印を返す。ないときと、つながらないときは "" */
export async function findUpdate() {
  try {
    const v = await placed("no-store");
    if (v && v !== mine) return v;
    return await toolIsOld() ? "tool" : "";
  } catch { return ""; }
}

/** 新しい版に切り替える。うまくいけば画面が読み込み直される */
export async function update() {
  if (await toolIsOld()) {
    await api("POST", "/api/restart");
    for (const end = Date.now() + 90000; ;) { // 起動し直すのに 20秒ほどかかることがある
      await new Promise((r) => setTimeout(r, 700));
      if (await toolIsOld().catch(() => true)) { if (Date.now() < end) continue; throw new Error("起動し直せませんでした。"); }
      break;
    }
  }
  await placed("reload"); // 端末に残っている古い画面の控えを、新しいものに入れ替える
  location.reload();
}
