import * as T from "./theory.js?v=351aa26c2be3";
import * as E from "./electric.js?v=351aa26c2be3";
import { lead, LEADS } from "./lead.js?v=351aa26c2be3";
import { neck, scaleNeck, leadNeck, describe } from "./neck.js?v=351aa26c2be3";
import { score, tabRow } from "./score.js?v=351aa26c2be3";
import { WEB, api } from "./store.js?v=351aa26c2be3";
import { parseLink, isNico, siteOf, pageOf, embedOf } from "./links.js?v=351aa26c2be3";
import { NicoVideo } from "./nico.js?v=351aa26c2be3";
import * as C from "./chordtext.js?v=351aa26c2be3";
import { Video } from "./video.js?v=351aa26c2be3";
import { findVideos, lookUp } from "./songle.js?v=351aa26c2be3";
import { findUpdate, update as switchVersion } from "./update.js?v=351aa26c2be3";

const $ = (id) => document.getElementById(id);
const audio = $("audio");
const SPEEDS = [0.5, 0.7, 0.85, 1], VIDEO_SPEEDS = [0.5, 0.75, 1]; // YouTube で選べる速さは決まっている
const TYPE_NAMES = { "": "メジャー", m: "m" };
const STYLES = ["power", "small", "solo", "lead"]; // エレキの弾き方
const SPACE = matchMedia("(hover: none)").matches ? "" : "（スペースキー）"; // iPhone などにはキーボードがない

let media = audio; // いま流しているもの。音声ファイルなら audio、YouTube なら Video、ニコニコ動画なら NicoVideo（同じ名前の操作を持つ）
let song = null;   // { id, title, artist, analysis, video, typed, songle }  video は動画かどうか。
                   // typed は自分でコードを入れたときだけ { text, beatsPerBar, chordBeats, anchors, steps, flats }、songle は Songle から受け取ったときだけ出典の URL
let edits = null;  // { chords, downbeats, capo, easy, guitar, tuning, lead, busy }  chords は実際に鳴っている音の名前。
                   // guitar は "acoustic"、エレキなら弾き方（STYLES）。tuning は 0 か、半音下げの -1。lead と busy はリードの種類と、音を増やすか
let shapes = new Map(); // パワーコード・カッティング・リードの、曲に合わせて選んだ押さえ方
let line = null;   // リードのとき { notes, parts, inBar: 小節ごとの音, at: 半拍ごとの、鳴っている音の番号（なければ -1）}
let shown = [];    // 画面に出す（＝押さえる形の）コード名。拍ごと
let bars = [];     // 各小節の { start, end }（拍の番号。end は含まない）
let beatEls = [], barEls = [], barOf = [];
let history = [];
let current = -2;  // いま光っている拍。-1 は最初の拍より前
let loop = null;   // null | { step: "from" } | { step: "to", from } | { step: "on", from, to }
let editing = false;
let syncing = null; // 動画に合わせて叩いている間だけ { session: 今回叩いた所, next: 次のコードの番号（null は時刻から選ぶ）, before: 始める前 }

/* ---------- 曲を開く ---------- */

$("pick").onclick = () => $("file").click();
$("file").onchange = () => { const f = $("file").files[0]; $("file").value = ""; if (f) openFile(f); };
$("reopen").onclick = () => { media.pause(); showStart(); $("q").focus(); $("q").select(); };
$("resume").onclick = () => { showVideo(null); $("start").hidden = true; $("player").hidden = false; };
let opening = false;
if (WEB) { // Web に置いた版（iPhone 用）には、PC の中の曲を扱う機能がない
  document.querySelectorAll("[data-pc]").forEach((e) => { e.hidden = true; });
  $("outside-head").textContent = "コード付きの動画を探す";
} else for (const type of ["dragover", "dragleave", "drop"]) {
  document.addEventListener(type, (e) => {
    e.preventDefault();
    $("start").classList.toggle("drop", type === "dragover");
    if (type === "drop" && e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
  });
}

const openFile = (file) => open(async () => {
  if (file.size === 0 || file.size > 500 * 1024 * 1024) throw new Error("ファイルが空か、大きすぎます（上限 500 MB）。");
  const s = await api("POST", "/api/songs", file);
  return { ...s, title: s.title ?? file.name.replace(/\.[^.]+$/, ""), src: () => URL.createObjectURL(file) };
});
const openFromLibrary = (id) => open(async () => (
  { ...await api("POST", `/api/library/${id}/open`), src: () => `/api/library/${id}/audio` }));

const NEWER = "新しいバージョンがあります。「更新」を押すと切り替わります。曲の記録は残ります。";
$("update-text").textContent = NEWER;
let newer = "", putOff = "", checked = 0, updating = false; // newer は見つけた新しい版、putOff は「あとで」を押した版
const UPDATED = "guitar-chords:updated"; // 切り替えた直後の画面に、そのことを出すための目印
/** 新しい版が出ていれば知らせる。画面に戻るたびに呼ばれるので、調べるのは 1分に 1回まで */
async function checkVersion() {
  if (Date.now() - checked < 60000) return;
  checked = Date.now();
  newer = await findUpdate() || newer;
  showUpdate();
}
/** 弾いている間と、動画に合わせて叩いている間は出さない */
function showUpdate() {
  if (updating) return;
  $("update").hidden = !newer || newer === putOff || !media.paused || Boolean(syncing);
  if ($("update").hidden) $("update-text").textContent = NEWER;
}
$("update-later").onclick = () => { putOff = newer; showUpdate(); };
$("update-go").onclick = async () => {
  await flushSave();
  if (song && $("saved").className === "bad") {
    $("update-text").textContent = "直した内容をまだ保存できていないので、更新を止めました。保存できてから、もう一度押してください。";
    return;
  }
  updating = true;
  $("update-go").hidden = $("update-later").hidden = true;
  $("update-text").textContent = WEB ? "更新しています…" : "更新しています。30秒ほどかかることがあります…";
  try { sessionStorage[UPDATED] = "1"; } catch { /* 切り替わった知らせが出ないだけ */ }
  try {
    await switchVersion();
  } catch (e) {
    updating = false;
    try { delete sessionStorage[UPDATED]; } catch { /* 同じ */ }
    $("update-go").hidden = $("update-later").hidden = false;
    $("update-text").textContent = WEB ? "更新できませんでした。インターネットにつながっているか確かめて、もう一度押してください。"
      : `更新できませんでした。${e.message} 直らないときは、このタブと「${location.origin}/」と書かれた黒い画面を閉じて、start.bat を開き直してください。`;
  }
};
addEventListener("focus", checkVersion);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });

function showStart() {
  checkVersion();
  $("player").hidden = true;
  $("start").hidden = false;
  $("resume").hidden = !song;
  $("start-error").hidden = true;
  searchLibrary();
}

/** begin は曲を渡して { id, title, artist, src } を返す関数 */
async function open(begin) {
  if (opening) return;
  opening = true;
  media.pause();
  await flushSave();
  $("player").hidden = true;
  $("start").hidden = false;
  $("resume").hidden = $("start-error").hidden = $("chooser").hidden = true;
  showVideo(null);
  $("start-status").hidden = false;
  scrollTo(0, 0);
  const began = Date.now();
  let stage = "曲を渡しています";
  const tick = () => { $("start-status").textContent = `${stage}（${Math.round((Date.now() - began) / 1000)}秒経過。初めての曲は 1分前後かかります）`; };
  tick();
  const timer = setInterval(tick, 500);
  try {
    const { id, title, artist, src } = await begin();
    for (;;) {
      const job = await api("GET", `/api/jobs/${id}`);
      if (job.state === "error") throw new Error(job.message);
      if (job.state === "done") break;
      stage = job.stage;
      await new Promise((r) => setTimeout(r, 500));
    }
    const data = await api("GET", `/api/songs/${id}`);
    if (audio.src.startsWith("blob:")) URL.revokeObjectURL(audio.src);
    audio.src = src();
    start({ id, title, artist, analysis: data.analysis }, data.edits);
  } catch (e) {
    $("start-error").textContent = e.message;
    $("start-error").hidden = false;
    $("resume").hidden = !song;
  } finally {
    clearInterval(timer);
    $("start-status").hidden = true;
    $("chooser").hidden = false;
    opening = false;
  }
}

/* ---------- 曲を探す ---------- */

// 押したときだけ、入れた言葉を渡して新しいタブで開く
const SITES = [
  ["YouTube で聴く", "https://www.youtube.com/results?search_query="],
  ["U-FRET でコード譜を見る", "https://www.ufret.jp/search.php?key="],
  ["mora で買う", "https://mora.jp/search/top?keyWord="],
  ["Amazon で買う", "https://www.amazon.co.jp/s?i=digital-music&k="],
];

/** 動画サイトの公式プレーヤーを出す。null で片付ける（隠すだけだと音が鳴り続ける） */
function showVideo(video) {
  $("youtube").hidden = !video;
  if (!video) return $("yt-player").replaceChildren();
  $("yt-watch").href = pageOf(video.id);
  $("yt-watch").textContent = `${siteOf(video.id)} で開く`;
  $("yt-speed").hidden = isNico(video.id);
  const src = embedOf(video.id);
  const saved = videos.some((v) => v.id === video.id);
  $("yt-open").hidden = !saved;
  $("yt-type").hidden = saved;
  $("yt-find").className = saved ? "" : "primary";
  $("yt-find").textContent = saved ? "コードを調べ直す" : "コードを調べて練習する";
  $("yt-open").onclick = () => openVideo(video.id);
  $("yt-type").onclick = () => openEntry(video.id, null);
  $("yt-find").onclick = () => {
    if (!saved || confirm("前に付けたコードと、直した内容は消えます。調べ直しますか？")) openFromSongle(video.id);
  };
  if ($("yt-player").firstChild?.src === src) return; // 再生中の動画を最初からにしない
  const frame = document.createElement("iframe");
  Object.assign(frame, { src, title: `${siteOf(video.id)} の動画`, allow: "autoplay; encrypted-media; fullscreen; picture-in-picture",
    referrerPolicy: "strict-origin-when-cross-origin" });
  $("yt-player").replaceChildren(frame);
}

let searchNo = 0, searchTimer = null, videos = []; // videos はコードを付けた動画 { id, title, artist }
const plain = (s) => s.normalize("NFKC").toLowerCase();

/** 曲の一覧の 1 行 */
function item(title, time, note, open) {
  const li = document.createElement("li"), b = document.createElement("button");
  const cell = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
  b.append(cell("b", title), cell("span", time), cell("small", note));
  b.onclick = open;
  li.append(b);
  return li;
}
async function searchLibrary() {
  clearTimeout(searchTimer);
  const no = ++searchNo, q = $("q").value.trim();
  try {
    ({ videos } = await api("GET", "/api/videos"));
  } catch { /* つながらないときの理由は、下の曲の検索で出る */ }
  if (no !== searchNo) return;
  const video = parseLink(q);
  showVideo(video?.id ? video : null);
  $("outside").hidden = !q || Boolean(video);
  $("results").hidden = Boolean(video);
  if (video) {
    $("found").textContent = video.error ?? (video.songle ? `Songle に登録されている曲です（元は ${siteOf(video.id)}）。` : "");
    return;
  }
  $("outside-links").replaceChildren(...SITES.map(([label, url]) => {
    const a = document.createElement("a");
    Object.assign(a, { href: url + encodeURIComponent(q), target: "_blank", rel: "noopener noreferrer", textContent: label });
    return a;
  }));
  const mine = videos.filter((v) => plain(q).split(/\s+/).every((w) => plain(`${v.title} ${v.artist}`).includes(w)));
  const saved = mine.map((v) => item(v.title || "題名のない動画", "", [v.artist, `コードを付けた ${siteOf(v.id)} の動画`].filter(Boolean).join("、"), () => openVideo(v.id)));
  if (WEB) {
    $("results").replaceChildren(...saved);
    $("found").textContent = mine.length ? `コードを付けた動画 ${mine.length}本。` : "";
    return;
  }
  let r;
  try {
    r = await api("GET", `/api/library?q=${encodeURIComponent(q)}`);
  } catch (e) {
    if (no === searchNo) $("found").textContent = e.message;
    return;
  }
  if (no !== searchNo) return; // 後から入れた言葉の結果を、前の結果で上書きしない
  $("results").replaceChildren(...saved,
    ...r.items.map((it) => item(it.title, it.duration ? clock(it.duration) : "",
      [it.artist, it.album].filter(Boolean).join("、") || "歌手名の情報なし", () => openFromLibrary(it.id))));
  $("found").textContent = (mine.length ? `コードを付けた動画 ${mine.length}本。` : "") + (r.scanning ? `曲を調べています（いま ${r.count}曲）`
    : !r.count ? "曲が見つかりませんでした。下の「曲を探す場所」で、曲を入れているフォルダーを追加してください。"
    : !q ? `この PC の曲 ${r.count}曲${r.total > r.items.length ? `のうち ${r.items.length}曲を表示` : ""}`
    : r.total ? `${r.total}曲見つかりました${r.total > r.items.length ? `（${r.items.length}曲まで表示）` : ""}`
    : mine.length ? "" : "この PC には見つかりませんでした。");
  $("folders").replaceChildren(...r.folders.map((f) => {
    const li = document.createElement("li"), s = document.createElement("span"), b = document.createElement("button");
    s.textContent = `${f.path}（${f.exists ? `${f.count}曲` : "見つかりません"}）`;
    b.textContent = "外す";
    b.title = "探す場所から外します。フォルダーや曲は消えません";
    b.onclick = () => changeLibrary("remove", JSON.stringify({ path: f.path }));
    li.append(s, b);
    return li;
  }));
  if (r.scanning && !$("start").hidden) searchTimer = setTimeout(searchLibrary, 1000);
}
$("q").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchLibrary, 150);
  webNo++;
  $("web").replaceChildren();
  $("web-note").hidden = true;
};
$("q").onkeydown = async (e) => {
  if (e.key !== "Enter" || e.isComposing) return; // 日本語の変換を決める Enter では動かさない
  await searchLibrary();
  if (!$("youtube").hidden) $("youtube").querySelector(".primary:not([hidden])").click();
  else if (!$("outside").hidden) $("web-go").click();
};

let webNo = 0;
$("web-go").onclick = async () => {
  const no = ++webNo, q = $("q").value.trim();
  const say = (text) => { $("web-note").textContent = text; $("web-note").hidden = false; };
  $("web").replaceChildren();
  say("探しています");
  let list;
  try {
    list = await findVideos(q);
  } catch (e) {
    if (no === webNo) say(e.message);
    return;
  }
  if (no !== webNo) return;
  $("web").replaceChildren(...list.map((v) => item(v.title, clock(v.duration), `${v.artist || "歌手名の情報なし"}、${siteOf(v.id)}`,
    () => (videos.some((s) => s.id === v.id) ? openVideo(v.id) : openFromSongle(v.id)))));
  say(list.length ? `Songle に登録されている動画 ${list.length}本。押すと、コードを受け取って練習を始めます。`
    : "コード付きの動画は見つかりませんでした。曲名だけで探すと見つかることがあります。新しい曲は登録されていないことが多いので、YouTube で動画を探して URL を貼り、自分でコードを入れてください。");
};

async function changeLibrary(action, body) {
  $("start-error").hidden = true;
  const buttons = $("places").querySelectorAll("button");
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await api("POST", `/api/library/${action}`, body);
  } catch (e) {
    $("start-error").textContent = e.message;
    $("start-error").hidden = false;
  }
  buttons.forEach((b) => { b.disabled = false; });
  searchLibrary();
}
$("add-folder").onclick = () => changeLibrary("add");
$("rescan").onclick = () => changeLibrary("scan");

const original = () => ({ chords: [...song.analysis.chords], downbeats: [...song.analysis.downbeats] });

function start(s, saved) {
  if (!s.video && media !== audio) {
    media.close();
    media = audio;
  }
  song = s;
  syncing = null;
  if (s.typed) retime();
  edits = { guitar: "acoustic", tuning: 0, lead: "phrase", busy: false, ...(saved ?? { ...original(), capo: 0, easy: false, guitar: lastGuitar() }) };
  if (!acoustic()) lastStyle = edits.guitar;
  $("paper").replaceChildren(); // 前の曲の楽譜が残っていると、ブラウザの印刷で出てしまう
  history = [];
  loop = null;
  editing = false;
  showTitle();
  $("saved").textContent = "";
  $("seek").max = s.analysis.duration;
  $("player").classList.toggle("with-video", Boolean(s.video));
  drawSpeeds(!s.video ? SPEEDS : isNico(s.id) ? [] : VIDEO_SPEEDS);
  setSpeed(1);
  $("start").hidden = true;
  $("player").hidden = false;
  render();
  $("sheet-area").scrollTop = 0;
}

function showTitle() {
  $("title").textContent = song.artist ? `${song.title}（${song.artist}）` : song.title;
  document.title = `${song.title || `${siteOf(song.id)} の動画`} | ギターコピー支援ツール`;
}

audio.onerror = () => {
  if (!song || media !== audio || !audio.src) return;
  guide("このファイルはブラウザで再生できない形式です。MP3 か M4A に変換して開いてください。");
};

/* ---------- 表示 ---------- */

const acoustic = () => edits.guitar === "acoustic";
/** 鳴っている音から、押さえる形の名前までの差（半音）。カポはアコギ、半音下げはエレキのときだけ使う */
const shift = () => (acoustic() ? -edits.capo : -edits.tuning);
const flats = () => song.typed && !shift() ? song.typed.flats : T.usesFlats(song.analysis.key && T.transpose(song.analysis.key, shift()));
const name = (c) => T.display(c, flats());
const usesEasy = () => edits.easy && (acoustic() || edits.guitar === "small");
const shapeOf = (c) => {
  const s = T.transpose(c, shift());
  return edits.guitar === "power" ? E.powerLabel(s) : usesEasy() ? T.simplify(s) : s;
};
const fingering = (c) => shapes.get(c) ?? T.fingering(c, usesEasy());

/** ソロで使う音の場所と、その図。キーが分からない曲は null */
const scaleKey = () => { const key = song.analysis.key ?? C.guessKey(edits.chords); return key && T.transpose(key, shift()); };
const scaleFor = (c) => scaleNeck(E.scaleOf(scaleKey(), c), `${name(scaleKey())} のペンタトニックの場所${c === "N" ? "" : `。赤は ${name(c)} に合う音`}`);
/** コードの図。ソロのときは、音の場所の図にする */
const picture = (c) => (edits.guitar === "solo" && scaleKey() ? scaleFor(c) : neck(fingering(c), name(c)));

/** リードの音を作り、小節ごとと半拍ごとに引けるようにする。キーが分からない曲は null */
function makeLine() {
  const made = lead(shown, bars, scaleKey(), { kind: edits.lead, busy: edits.busy });
  if (!made) return null;
  const inBar = bars.map(() => []), at = [];
  let n = 0, on = -1;
  shown.forEach((c, i) => {
    if (c !== shown[i - 1]) on = -1;
    for (const half of [false, true]) {
      const note = made.notes[n];
      if (note?.beat === i && note.half === half) {
        inBar[barOf[i]].push({ ...note, beat: i - bars[barOf[i]].start, n });
        on = n++;
      }
      at.push(on);
    }
  });
  return { ...made, inBar, at };
}
const barForTab = (n) => ({ no: n + 1, chords: shown.slice(bars[n].start, bars[n].end), notes: line?.inBar[n] });
const LEAD_NAMES = { phrase: "フレーズ", double: "2音の和音", arpeggio: "アルペジオ" };
const LEAD_HINTS = {
  phrase: "コードごとのフレーズです。コード進行に合わせて自動で作ったもので、原曲のフレーズではありません。同じコードでは、いつも同じフレーズを弾きます。",
  double: "コードごとの、2本の弦を一緒に鳴らす形です。鳴らさない弦には、余った指で軽く触れておきます。原曲の弾き方ではありません。",
  arpeggio: "コードごとの形です。形を押さえたまま、弦を1本ずつ鳴らします。原曲の弾き方ではありません。",
};

const USED_HINTS = {
  acoustic: "曲を流す前に、この形を1つずつ練習しておくと弾きやすくなります。多く出てくる順に並んでいます。",
  power: "鳴らすのは太い弦の2〜3本だけです。人さし指を軽く寝かせて細い弦に触れておくと、余計な音が鳴りません。形はほとんど同じで、場所だけが変わります。多く出てくる順に並んでいます。",
  small: "鳴らすのは細い弦だけです。弾いた直後に左手の力を抜くと、音が短く切れてカッティングになります。多く出てくる順に並んでいます。",
  solo: "ソロの後ろで鳴っているコードです。多く出てくる順に並んでいます。",
};

function facts() {
  const { key, tempo, beatsPerBar, beatsFound, tuningCents } = song.analysis;
  if (song.video) return (tempo ? `テンポ 約${tempo}、` : "") + `${beatsPerBar}拍子`;
  const list = [];
  if (key) list.push(`キー ${T.display(key, T.usesFlats(key))}`);
  list.push(beatsFound ? `テンポ ${tempo}、${beatsPerBar}拍子` : "拍が見つからなかったため、0.5秒ごとに区切っています");
  if (Math.abs(tuningCents) >= 15) list.push(`音程が標準より少し${tuningCents > 0 ? "高い" : "低い"}曲です。チューナーの基準を ${Math.round(440 * 2 ** (tuningCents / 1200))}Hz にすると合います`);
  return list.join("　");
}

function render() {
  const { beats } = song.analysis;
  shown = edits.chords.map(shapeOf);
  shapes = ["power", "small"].includes(edits.guitar) ? E.plan(shown, edits.guitar) : new Map();
  bars = [];
  barOf = [];
  beats.forEach((_, i) => {
    if (i === 0 || edits.downbeats[i]) bars.push({ start: i, end: i });
    bars.at(-1).end = i + 1;
    barOf.push(bars.length - 1);
  });
  line = edits.guitar === "lead" ? makeLine() : null;
  if (line) shapes = new Map([...line.parts].filter(([, p]) => p.shape).map(([c, p]) => [c, p.shape]));

  $("facts").textContent = facts();

  $("sheet").replaceChildren();
  beatEls = [];
  barEls = bars.map((b, n) => {
    const bar = document.createElement("div");
    bar.className = "bar";
    const no = document.createElement("span");
    no.className = "no";
    no.textContent = n + 1;
    bar.append(no);
    for (let i = b.start; i < b.end; i++) {
      const cell = document.createElement("button");
      cell.className = "beat";
      cell.tabIndex = i === b.start ? 0 : -1;
      cell.setAttribute("aria-label", `${n + 1}小節 ${i - b.start + 1}拍目 ${name(shown[i])}`);
      const changed = i === 0 || shown[i] !== shown[i - 1];
      if (changed || i === b.start) {
        const label = document.createElement("span");
        label.textContent = name(shown[i]);
        if (!changed) label.className = "same";
        cell.append(label);
      }
      cell.onmousedown = (e) => e.preventDefault();
      cell.onclick = () => clickBeat(i);
      bar.append(cell);
      beatEls.push(cell);
    }
    $("sheet").append(bar);
    return bar;
  });
  $("sheet").classList.toggle("editing", editing);

  const count = new Map();
  for (const c of shown) if (c !== "N") count.set(c, (count.get(c) ?? 0) + 1);
  $("used-list").replaceChildren(...[...count].sort((a, b) => b[1] - a[1]).map(([c]) => {
    const item = document.createElement("div");
    const p = document.createElement("p");
    p.className = "chord-name";
    p.textContent = name(c);
    const part = line?.parts.get(c);
    if (part) item.append(tabRow([{ no: "", chords: Array(4).fill(c), notes: part.notes }], null, { name, per: 1 }), leadNeck(part, null, `${name(c)} で使う場所`));
    else item.append(p, neck(fingering(c), name(c)));
    return item;
  }));

  $("used-hint").textContent = line ? LEAD_HINTS[edits.lead] : USED_HINTS[edits.guitar] ?? "";

  $("player").classList.toggle("solo", edits.guitar === "solo");
  $("player").classList.toggle("lead", Boolean(line));
  for (const b of $("guitars").children) b.setAttribute("aria-pressed", (b.dataset.v === "acoustic") === acoustic());
  $("style-label").hidden = $("tuning-label").hidden = acoustic();
  $("capo-label").hidden = !acoustic();
  $("easy").hidden = !acoustic() && edits.guitar !== "small";
  if (!acoustic()) $("style").value = edits.guitar;
  $("tuning").value = edits.tuning;
  $("lead-label").hidden = $("busy-label").hidden = edits.guitar !== "lead";
  $("lead").value = edits.lead;
  $("busy").value = Number(edits.busy);
  $("capo").value = edits.capo;
  $("easy").setAttribute("aria-pressed", edits.easy);
  const tip = T.suggestCapo(edits.chords, edits.easy);
  $("capo-tip").hidden = !acoustic() || tip === edits.capo;
  $("capo-tip").textContent = tip ? `カポ ${tip} にすると押さえやすい` : "カポなしの方が押さえやすい";
  $("capo-tip").onclick = () => change({ capo: tip }, false);
  $("edit").setAttribute("aria-pressed", editing);
  $("edit").textContent = song.typed ? "コードを入れ直す" : "コードを直す";
  $("undo").hidden = Boolean(song.typed);
  $("video-tools").hidden = !song.typed;
  $("credit").hidden = $("no-print").hidden = !song.songle;
  $("credit").href = song.songle ?? "";
  $("print").hidden = Boolean(song.songle);
  $("undo").disabled = !history.length;
  $("reset").hidden = same(edits.chords, song.analysis.chords) && same(edits.downbeats, song.analysis.downbeats);
  showLoop();
  current = -2;
  update();
}

const same = (a, b) => a.every((v, i) => v === b[i]);

function beatAt(t) {
  const { beats } = song.analysis;
  let lo = 0, hi = beats.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (beats[m] <= t + 0.01) lo = m + 1; else hi = m; }
  return lo - 1;
}

function update() {
  if (!song) return;
  if (loop?.step === "on") {
    const end = beatTime(bars[loop.to].end);
    const from = beatTime(bars[loop.from].start);
    if (!media.paused && (media.currentTime >= end || media.currentTime < from - 0.3)) media.currentTime = from;
  }
  const t = media.currentTime;
  if (song.video && media.duration && media.duration !== song.analysis.duration) $("seek").max = song.analysis.duration = media.duration;
  $("time").textContent = `${clock(t)} / ${clock(song.analysis.duration)}`;
  if (document.activeElement !== $("seek") || !seeking) $("seek").value = t;
  const i = song.typed ? videoBeat(t) : Math.max(0, beatAt(t));
  if (i !== current) showBeat(i);
  if (line) showNote(t);
  if (i < 0) $("countdown").textContent = synced() && !syncing ? `最初のコードまで ${Math.ceil(beatTime(0) - t)}秒` : "最初のコード";
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const beatTime = (i) => song.analysis.beats[i] ?? song.analysis.end ?? song.analysis.duration;

let lastNow, lastNext, lastNote, tabFrom, litBar;
function showBeat(i) {
  const redraw = current === -2;
  $("sheet").querySelectorAll(".on, .run").forEach((e) => e.classList.remove("on", "run"));
  current = i;
  if (i < 0) return showBefore();
  let from = i, to = i + 1;
  while (from > 0 && shown[from - 1] === shown[i]) from--;
  while (to < shown.length && shown[to] === shown[i]) to++;
  for (let k = from; k < to; k++) beatEls[k].classList.add("run");
  beatEls[i].classList.add("on");

  const bar = bars[barOf[i]];
  $("pulse").replaceChildren(...Array.from({ length: bar.end - bar.start }, (_, k) => {
    const dot = document.createElement("i");
    if (k === i - bar.start) dot.className = "on";
    return dot;
  }));

  // くり返し中は、範囲の終わりの次に来るのは範囲の最初のコード
  let next = shown[to], left = to - i;
  if (loop?.step === "on" && to >= bars[loop.to].end && i < bars[loop.to].end) {
    left = bars[loop.to].end - i;
    next = shown[bars[loop.from].start];
  }
  if (redraw || shown[i] !== lastNow) {
    lastNow = shown[i];
    $("now-name").textContent = name(lastNow);
    if (!line) $("now-neck").replaceChildren(picture(lastNow));
    $("now-text").textContent = explain(lastNow);
  }
  if (redraw || next !== lastNext) {
    lastNext = next;
    $("next-name").textContent = next ? name(next) : "";
    if (!line) $("next-neck").replaceChildren(...(next ? [picture(next)] : []));
  }
  if (line) showTab(barOf[i], redraw);
  $("countdown").textContent = next ? `次のコードまで ${left}拍` : "最後のコードです";
  if (!media.paused) keepInView(barOf[i]);
  litBar = barOf[i];
}

/** リードの TAB 譜を、小節 n とその次の小節まで出す。くり返し中は、範囲の最後の次に最初の小節を出す */
function showTab(n, redraw) {
  lastNote = -2;
  if (n === tabFrom && !redraw) return;
  tabFrom = n;
  const next = loop?.step === "on" && n === loop.to ? loop.from : n + 1;
  const show = next === n || bars[n].end - bars[n].start > 6 ? [n] : [n, next]; // 拍の多い小節は、数字が細くならないように 1 小節だけ出す
  $("next-neck").replaceChildren(tabRow(show.filter((k) => k < bars.length).map(barForTab), null, { name, per: show.length }));
}

/** いま弾く音に色を付ける */
function showNote(t) {
  const i = Math.max(0, current), from = beatTime(i);
  const n = current < 0 ? -1 : line.at[i * 2 + (t - from >= (beatTime(i + 1) - from) / 2 - 0.01 ? 1 : 0)];
  if (n === lastNote) return;
  lastNote = n;
  $("now-neck").replaceChildren(leadNeck(line.parts.get(shown[i]), line.notes[n]?.marks, `${name(shown[i])} で使う場所`));
  for (const g of $("next-neck").querySelectorAll(".tab-note")) g.classList.toggle("on", Number(g.dataset.n) === n);
}

/** いまのコードの図に添える説明 */
function explain(c) {
  if (edits.guitar === "lead" && !line) return "曲のキーが分からないため、フレーズを作れません。「2音の和音」も同じです。「アルペジオ」は使えます。";
  if (line?.parts.has(c)) return "赤い音をいま弾きます。数字は指です。" + (edits.lead === "arpeggio" ? "形を押さえたまま、1本ずつ鳴らします。"
    : `人さし指を${line.parts.get(c).first}フレットに置いたまま、1フレットに指1本で弾きます。`);
  if (edits.guitar === "solo") return scaleKey()
    ? `${name(scaleKey())} のペンタトニック。赤はいまのコードに合う音（伸ばすと合う）、四角は曲の中心の音（終わりに弾くと落ち着く）、数字は指です。`
    : "曲のキーが分からないため、ソロの音の場所を出せません。";
  const s = fingering(c);
  return s ? (acoustic() && edits.capo ? "カポのすぐ右を1フレットと数えます。" : "") + describe(s) : "ここはコードがありません（前奏の始まり、無音、打楽器だけの所など）";
}

/** 動画の、最初のコードより前。右側に最初のコードを出しておく */
function showBefore() {
  lastNow = null;
  lastNext = shown[0];
  $("pulse").replaceChildren();
  $("now-name").textContent = "\u00a0";
  const solo = edits.guitar === "solo";
  $("now-neck").replaceChildren(solo ? picture("N") : neck(null));
  $("now-text").textContent = solo ? explain("N") : synced() && !syncing ? "まだコードは始まっていません" : "";
  $("next-name").textContent = name(lastNext);
  if (line) return showTab(0, true);
  $("next-neck").replaceChildren(picture(lastNext));
}

function keepInView(n) {
  const area = $("sheet-area"), a = area.getBoundingClientRect(), b = barEls[n].getBoundingClientRect();
  const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  if (getComputedStyle(area).overflowY !== "visible") {
    if (b.top < a.top || b.bottom + b.height + 10 > a.bottom) area.scrollTo({ top: area.scrollTop + b.top - a.top - 12, behavior });
    return;
  }
  // iPhone などでは画面全体が動く。直前に光っていた小節が見えているとき（譜面を見ながら弾いているとき）だけ送る
  const stage = $("stage"), top = getComputedStyle(stage).position === "sticky" ? stage.getBoundingClientRect().bottom : 0;
  const before = barEls[litBar]?.getBoundingClientRect();
  if (before && before.bottom > top && before.top < innerHeight && (b.bottom > innerHeight || b.top < top)) scrollBy({ top: b.top - top - 12, behavior });
}

/* ---------- 再生 ---------- */

function frame() { update(); if (!media.paused) requestAnimationFrame(frame); }
function played() { $("play").textContent = "止める"; if ($("guide").textContent === PRESS) guide(null); showSync(); frame(); }
function paused() { $("play").textContent = "再生"; showSync(); update(); }
function ended() {
  if (loop?.step === "on") { media.currentTime = beatTime(bars[loop.from].start); media.play(); } else paused();
}
audio.onplay = played;
audio.onpause = paused;
audio.onseeked = audio.ontimeupdate = () => { if (media === audio) update(); };
audio.onended = ended;
const PRESS = "再生が始まらないときは、動画の中の再生ボタンを押してください。";
function toggle() {
  if (!media.paused) return media.pause();
  const asked = media;
  media.play()?.catch(() => {});
  // iPhone では、最初の 1 回だけ、動画の中のボタンでないと再生が始まらないことがある。再生できない理由が出ているときは、上書きしない
  if (song.video) setTimeout(() => { if (media === asked && media.paused && !media.currentTime && $("guide").hidden) { guide(PRESS); scrollTo(0, 0); } }, 3000); // 動画が見えるところまで戻す
}
$("play").onclick = toggle;
// 幅の狭い画面では、譜面まで送っても残る青い部分に再生ボタンを置く
const narrow = matchMedia("(max-width: 860px)");
const placePlay = () => $(narrow.matches ? "now-side" : "controls").prepend($("play"));
narrow.onchange = placePlay;
placePlay();

function moveBar(d) {
  if (syncing || !synced()) { media.currentTime = Math.max(0, media.currentTime + 5 * d); return; }
  let n = barOf[Math.max(0, beatAt(media.currentTime))];
  // 小節の途中で戻ったときは、まずその小節の頭へ
  if (d < 0 && media.currentTime - beatTime(bars[n].start) > 0.6) d = 0;
  n = Math.min(bars.length - 1, Math.max(0, n + d));
  media.currentTime = beatTime(bars[n].start);
}
$("back").onclick = () => moveBar(-1);

let seeking = false;
$("seek").onpointerdown = () => { seeking = true; };
$("seek").onpointerup = $("seek").onchange = () => { seeking = false; };
$("seek").oninput = () => { media.currentTime = Number($("seek").value); };

function drawSpeeds(list) {
  $("speeds").firstElementChild.textContent = list.length ? "速さ" : "ニコニコ動画は速さを変えられません";
  $("speeds").querySelectorAll("button").forEach((b) => b.remove());
  for (const v of list) {
    const b = document.createElement("button");
    b.textContent = v === 1 ? "ふつう" : `${v * 100}%`;
    b.dataset.v = v;
    b.onclick = () => setSpeed(v);
    $("speeds").append(b);
  }
}
function setSpeed(v) {
  audio.preservesPitch = true;
  media.defaultPlaybackRate = media.playbackRate = v;
  for (const b of $("speeds").querySelectorAll("button")) b.setAttribute("aria-pressed", Number(b.dataset.v) === v);
}

// スペースと矢印は、どのボタンを押した後でも再生の操作に使えるようにする
const playerKeys = (e) => song && !$("player").hidden && !$("editor").open && !$("printer").open && !$("entry").open && !e.ctrlKey && !e.altKey && !e.metaKey
  && !["SELECT", "INPUT"].includes(e.target.tagName);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && loop && loop.step !== "on") { loop = null; showLoop(); return; }
  if (!playerKeys(e)) return;
  if (e.key === " ") { e.preventDefault(); if (!e.repeat) (syncing ? tap : toggle)(); }
  if (e.key === "ArrowLeft") { e.preventDefault(); moveBar(-1); }
  if (e.key === "ArrowRight") { e.preventDefault(); moveBar(1); }
});
document.addEventListener("keyup", (e) => { if (e.key === " " && playerKeys(e)) e.preventDefault(); });

/* ---------- くり返し ---------- */

function guide(text) { $("guide").textContent = text ?? ""; $("guide").hidden = !text; }

$("loop").onclick = () => {
  loop = loop ? null : { step: "from" };
  if (loop && editing) { editing = false; render(); } else { showLoop(); current = -2; update(); }
};

function showLoop() {
  const on = loop?.step === "on";
  barEls.forEach((el, n) => el.classList.toggle("in-loop",
    on ? n >= loop.from && n <= loop.to : loop?.step === "to" && n === loop.from));
  $("loop").textContent = on ? "くり返しをやめる" : loop ? "選ぶのをやめる" : "くり返す範囲を選ぶ";
  $("loop").setAttribute("aria-pressed", Boolean(loop));
  $("loop").disabled = Boolean(syncing) || !synced();
  $("back").textContent = $("loop").disabled ? "5秒もどる" : "1小節もどる";
  showSync();
  guide(syncing ? null : !synced() ? "コードはまだ動画に合っていません。下の「タイミングを合わせる」を押してください" : editing ? "直したいコードを、下の譜面でクリックしてください"
    : loop?.step === "from" ? "くり返しの最初の小節を、下の譜面でクリックしてください"
    : loop?.step === "to" ? "くり返しの最後の小節をクリックしてください（1小節だけなら同じ小節）" : null);
}

function clickBeat(i) {
  if (syncing) return syncFrom(i);
  if (!synced()) return;
  if (editing) return openEditor(i);
  const n = barOf[i];
  if (loop?.step === "from") { loop = { step: "to", from: n }; return showLoop(); }
  if (loop?.step === "to") {
    loop = { step: "on", from: Math.min(loop.from, n), to: Math.max(loop.from, n) };
    media.currentTime = beatTime(bars[loop.from].start);
    showLoop();
    current = -2;
    return update();
  }
  if (loop?.step === "on" && (n < loop.from || n > loop.to)) { loop = null; showLoop(); }
  media.currentTime = beatTime(i);
}

/* ---------- 直す・設定・保存 ---------- */

function change(patch, undoable = true) {
  if (undoable) history.push({ chords: edits.chords, downbeats: edits.downbeats });
  if (patch.downbeats) loop = null; // 小節の区切りが変わると範囲の意味が変わる
  edits = { ...edits, ...patch };
  render();
  save();
}

for (let i = 0; i <= 11; i++) $("capo").append(new Option(i ? `${i}フレット` : "なし", i));
$("capo").onchange = () => { change({ capo: Number($("capo").value) }, false); $("capo").blur(); };
$("easy").onclick = () => change({ easy: !edits.easy }, false);

// 最後に選んだギターを覚えておき、初めて開く曲に使う。Web に置いた版は、同じアカウントのほかのサイトと保存場所を共有するので名前を長くする
const LAST = WEB ? "guitar-chords:guitar" : "guitar";
let lastStyle = "power";
function lastGuitar() {
  try { return STYLES.find((g) => g === localStorage[LAST]) ?? "acoustic"; } catch { return "acoustic"; }
}
function setGuitar(guitar) {
  if (guitar !== "acoustic") lastStyle = guitar;
  try { localStorage[LAST] = guitar; } catch { /* 覚えられないときは、曲ごとの設定だけになる */ }
  change({ guitar }, false);
}
for (const b of $("guitars").children) b.onclick = () => {
  if ((b.dataset.v === "acoustic") !== acoustic()) setGuitar(b.dataset.v === "acoustic" ? "acoustic" : lastStyle);
};
$("style").onchange = () => { setGuitar($("style").value); $("style").blur(); };
$("tuning").onchange = () => { change({ tuning: Number($("tuning").value) }, false); $("tuning").blur(); };
for (const v of LEADS) $("lead").append(new Option(LEAD_NAMES[v], v));
$("lead").onchange = () => { change({ lead: $("lead").value }, false); $("lead").blur(); };
$("busy").onchange = () => { change({ busy: $("busy").value === "1" }, false); $("busy").blur(); };
$("edit").onclick = () => { if (song.typed) return openEntry(song.id, song); editing = !editing; if (editing && loop?.step !== "on") loop = null; if (editing) media.pause(); render(); };
$("undo").onclick = () => change(history.pop(), false);
$("reset").onclick = () => change(original());

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 400);
}
async function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const note = $("saved");
  try {
    const { title, artist, songle, analysis } = song;
    if (songle) await api("PUT", `/api/videos/${song.id}`, JSON.stringify({ title, artist, songle, analysis, edits }));
    else if (song.typed) {
      const { text, beatsPerBar, chordBeats, anchors } = song.typed;
      await api("PUT", `/api/videos/${song.id}`, JSON.stringify({ title, text, beatsPerBar, chordBeats, anchors, capo: edits.capo, easy: edits.easy, guitar: edits.guitar, tuning: edits.tuning, lead: edits.lead, busy: edits.busy }));
    } else await api("PUT", `/api/songs/${song.id}`, JSON.stringify(edits));
    note.className = "";
    note.textContent = "保存しました";
  } catch (e) {
    note.className = "bad";
    note.textContent = `保存できていません。${e.message}`;
  }
}
addEventListener("beforeunload", (e) => { if (saveTimer) { flushSave(); e.preventDefault(); } });
document.addEventListener("visibilitychange", () => { if (document.hidden) flushSave(); }); // iPhone は、ほかのアプリに移ると画面ごと終わることがある

/* ---------- 動画に付けるコード ---------- */

const synced = () => !song?.typed || song.typed.anchors.length > 1;

async function openVideo(id) {
  if (opening) return;
  media.pause();
  await flushSave();
  if (song?.video && song.id === id) return $("resume").onclick();
  $("start-error").hidden = true;
  try {
    const saved = await api("GET", `/api/videos/${id}`);
    (saved.analysis ? startAnalyzed : startTyped)(saved);
  } catch (e) {
    $("start-error").textContent = e.message;
    $("start-error").hidden = false;
  }
}

/** 解析済みのコードを Songle から受け取って始める */
async function openFromSongle(id) {
  if (opening) return;
  opening = true;
  media.pause();
  await flushSave();
  $("start-error").hidden = true;
  $("start-status").textContent = "コードを調べています";
  $("start-status").hidden = false;
  scrollTo(0, 0);
  try {
    const r = await lookUp(id);
    if (!r) throw new Error("この動画のコードは Songle に登録されていませんでした。曲名で探すと、同じ曲の別の動画（YouTube かニコニコ動画）が見つかることがあります。「自分でコードを入れる」でも練習できます。");
    startAnalyzed({ ...r, id, edits: null });
    save();
  } catch (e) {
    $("start-error").textContent = e.message;
    $("start-error").hidden = false;
  } finally {
    $("start-status").hidden = true;
    opening = false;
  }
}

/** 動画のプレーヤーを練習画面に付ける。同じ動画なら、そのまま使う */
function attach(id) {
  showVideo(null);
  if (song?.video && song.id === id) return;
  media.close?.();
  media = new (isNico(id) ? NicoVideo : Video)($("video-box"), id, {
    ready() { if (!song.title && media.title) { song.title = [...media.title].slice(0, 100).join(""); showTitle(); save(); } update(); },
    play() { leaveFrame(); played(); }, pause() { leaveFrame(); paused(); }, ended, seeked: update, error: (m) => guide(m),
  });
}

/** Songle の解析結果で始める。画面は、音声ファイルを解析したときと同じように使える */
function startAnalyzed({ id, title, artist, songle, analysis, edits: saved }) {
  attach(id);
  start({ id, title, artist, songle, analysis, video: true }, saved);
}

/** 自分で入れたコードで始める。saved は保存されている内容、または入れたばかりの内容 */
function startTyped(saved) {
  const { id, title, text, beatsPerBar, chordBeats, anchors } = saved;
  const { chords, downbeats, steps } = C.readText(text, beatsPerBar, chordBeats);
  attach(id);
  const analysis = { chords, downbeats, beatsPerBar, key: C.guessKey(chords), duration: media.duration };
  start({ id, title, artist: null, analysis, video: true, typed: { text, beatsPerBar, chordBeats, anchors, steps, flats: C.writesFlats(text, chords) } },
    { chords, downbeats, capo: saved.capo, easy: saved.easy, guitar: saved.guitar ?? "acoustic", tuning: saved.tuning ?? 0, lead: saved.lead ?? "phrase", busy: saved.busy ?? false });
}

/** 動画を押すとキー操作が動画の側に移り、スペースキーが届かなくなる。押した後に取り戻す */
function leaveFrame() {
  if (document.activeElement?.tagName !== "IFRAME") return;
  document.activeElement.blur();
  window.focus();
}

function setAnchors(anchors) {
  song.typed.anchors = anchors;
  retime();
  $("facts").textContent = facts();
  current = -2;
  update();
}
function retime() {
  const times = C.timeline(song.typed.anchors, song.analysis.chords.length);
  song.analysis.end = times.pop();
  song.analysis.beats = times;
  song.analysis.tempo = C.tempoOf(song.typed.anchors);
}

/** 動画でいま光らせる拍。-1 はまだ始まっていない */
function videoBeat(t) {
  if (!syncing) return synced() ? beatAt(t) : -1;
  // 叩き始めは速さが分からないので、叩いたコードを出しておく
  const { session } = syncing;
  return session.length >= C.SURE || (!session.length && synced()) ? beatAt(t) : session.at(-1)?.[0] ?? -1;
}

$("sync-open").onclick = () => {
  loop = null;
  syncing = { session: [], next: synced() ? null : 0, before: song.typed.anchors };
  if (!synced()) song.typed.anchors = [];
  showLoop();
  current = -2;
  update();
  $("tap").focus();
};
$("sync-redo").onclick = () => {
  syncing.session = [];
  syncing.next = 0;
  media.pause();
  media.currentTime = 0;
  setAnchors([]);
  showSync();
};
$("sync-cancel").onclick = () => { const { before } = syncing; endSync(); setAnchors(before); save(); };
$("sync-done").onclick = () => endSync();
$("tap").onclick = tap;

function endSync(message) {
  syncing = null;
  showLoop();
  current = -2;
  update();
  if (message) guide(message);
}

/** 合わせ直す最初のコードを、譜面で選んだとき */
function syncFrom(i) {
  const k = song.typed.steps.findLastIndex((s) => s <= i);
  syncing.session = [];
  syncing.next = k;
  if (synced()) media.currentTime = Math.max(0, beatTime(song.typed.steps[k]) - 3);
  showSync();
}

function tap() {
  if (media.paused) return toggle();
  const { steps, anchors } = song.typed, t = Math.round(media.currentTime * 1000) / 1000;
  if (syncing.session.length && t < syncing.session.at(-1)[1] - 0.5) { // 少しもどって叩き直している
    syncing.session = [];
    syncing.next = synced() ? null : 0;
  }
  const k = syncing.next === null ? C.nearestStep(steps, anchors, t) : C.tapTarget(steps, syncing.session, syncing.next, t);
  if (k === null) return;
  syncing.session.push([steps[k], t]);
  syncing.next = k + 1;
  setAnchors(C.addAnchor(anchors, steps[k], t));
  save();
  $("tap").classList.remove("hit");
  void $("tap").offsetWidth; // 続けて叩いたときも、毎回光らせる
  $("tap").classList.add("hit");
  if (k === steps.length - 1) endSync("最後のコードまで合いました。最初から流して確かめてみてください");
  else showSync();
}

function showSync() {
  showUpdate();
  $("sync").hidden = !syncing;
  $("sync-open").hidden = $("nudge").hidden = Boolean(syncing);
  $("nudge").hidden ||= !synced();
  $("sheet").querySelector(".target")?.classList.remove("target");
  if (!syncing) return;
  const { session, next, before } = syncing, { steps } = song.typed;
  $("tap").textContent = media.paused ? `動画を再生${SPACE}` : `叩く${SPACE}`;
  $("sync-cancel").hidden = before.length < 2;
  if (next === null) {
    $("sync-text").textContent = "コードが変わる瞬間に叩くと、そこから合わせ直します。大きくずれているときは、先に譜面でそのコードをクリックします。";
    return;
  }
  beatEls[steps[next]].classList.add("target");
  const what = `「${name(shown[steps[next]])}」（${barOf[steps[next]] + 1}小節目）`;
  $("sync-text").textContent = !session.length
    ? `${media.paused ? "動画を再生し、" : ""}${what}が鳴った瞬間に叩きます。続けて、次のコードが鳴るたびに叩きます。`
    : `次は${what}。${session.length >= C.SURE ? "最後まで叩くほど正確です。途中で終わると、残りは同じ速さで続きます。" : "同じコードが続くときも、1つずつ叩きます。"}`;
}

for (const [id, d, word] of [["nudge-early", -0.1, "早く"], ["nudge-late", 0.1, "遅く"]]) {
  $(id).onclick = () => {
    setAnchors(C.shift(song.typed.anchors, d));
    save();
    guide(`表示を 0.1秒${word}しました`);
  };
}

let entry = null; // コードを入れる画面で扱っている { id, old }  old は入れ直すときの song
function openEntry(id, old) {
  entry = { id, old };
  media.pause();
  $("en-title").value = old?.title ?? "";
  $("en-text").value = old?.typed.text ?? "";
  $("en-beats").value = old ? `${old.typed.beatsPerBar},${old.typed.chordBeats}` : "4,4";
  $("entry").returnValue = "cancel";
  checkEntry();
  $("entry").showModal();
  $("en-text").focus();
}
const entryBeats = () => $("en-beats").value.split(",").map(Number);
function checkEntry() {
  const r = C.readText($("en-text").value, ...entryBeats());
  const flat = C.writesFlats($("en-text").value, r.chords);
  $("en-go").disabled = !r.steps.length || r.errors.length > 0;
  $("en-check").classList.toggle("bad", r.errors.length > 0);
  $("en-check").textContent = r.errors.length ? `読めない所があります：${r.errors.slice(0, 5).join("、")}`
    : !r.steps.length ? "まだコードがありません。"
    : `${r.downbeats.filter(Boolean).length}小節、コード ${r.steps.length}個。`
      + (r.notes.length ? `図は近いコードで出します：${r.notes.map(([a, b]) => `${a} は ${T.display(b, flat)}`).join("、")}` : "");
  const title = $("en-title").value.trim();
  $("en-find").hidden = !title;
  $("en-find").href = SITES.find(([, url]) => url.includes("ufret"))[1]
    + encodeURIComponent(title.replace(/[【[(（].*?[】\])）]/g, " ").trim() || title); // 【Official Video】などは探す言葉から外す
}
$("en-title").oninput = $("en-text").oninput = $("en-beats").onchange = checkEntry;
$("entry").onclose = () => {
  if ($("entry").returnValue !== "ok") return;
  const { id, old } = entry, text = $("en-text").value, [beatsPerBar, chordBeats] = entryBeats();
  let anchors = old?.typed.anchors ?? [];
  if (old && old.typed.chordBeats !== chordBeats) { // 拍の数え方が変わっても、叩いたコードの順番は同じ
    const { steps } = C.readText(text, beatsPerBar, chordBeats);
    anchors = anchors.flatMap(([b, t]) => { const s = steps[old.typed.steps.indexOf(b)]; return s === undefined ? [] : [[s, t]]; });
  }
  startTyped({ id, title: $("en-title").value.trim(), text, beatsPerBar, chordBeats, anchors, capo: old ? edits.capo : 0, easy: old ? edits.easy : false,
    guitar: old ? edits.guitar : lastGuitar(), tuning: old ? edits.tuning : 0, lead: old ? edits.lead : "phrase", busy: old ? edits.busy : false });
  save();
  if (!synced()) $("sync-open").click();
};

/* ---------- 印刷 ---------- */

function makeScore() {
  const tab = $("pr-kind").value === "tab";
  $("pr-pattern-label").hidden = !tab || Boolean(line);
  const part = $("pr-range").value === "loop" && loop?.step === "on" ? [loop.from, loop.to + 1] : [0];
  const numbered = bars.map((_, n) => barForTab(n));
  const leading = line && tab, box = leading && edits.lead !== "arpeggio" && [...line.parts.values()][0];
  return score({ title: song.title, artist: song.artist, facts: facts(), note: song.typed && "自分で入れたコードです。", capo: acoustic() ? edits.capo : 0, tuning: acoustic() ? 0 : edits.tuning, lead: Boolean(leading), boxes: !(leading && edits.lead === "phrase"),
    guide: box ? `リード（${LEAD_NAMES[edits.lead]}）。人さし指を${box.first}フレットに置いたまま、1フレットに指1本で弾きます。` : leading ? `リード（${LEAD_NAMES[edits.lead]}）。形を押さえたまま、弦を1本ずつ鳴らします。` : null, bars: numbered.slice(...part) },
    { tab, pattern: $("pr-pattern").value, name, shapeOf: fingering });
}
$("print").onclick = () => {
  media.pause();
  $("pr-range-label").hidden = loop?.step !== "on";
  $("pr-range").value = loop?.step === "on" ? "loop" : "all";
  if (edits.guitar === "power") $("pr-pattern").value = "rock";
  else if ($("pr-pattern").value === "rock") $("pr-pattern").value = "simple";
  $("preview").replaceChildren(makeScore());
  $("printer").showModal();
  $("preview").scrollTop = 0;
};
for (const id of ["pr-kind", "pr-pattern", "pr-range"]) $(id).onchange = () => $("preview").replaceChildren(makeScore());
$("pr-close").onclick = () => $("printer").close();
$("pr-go").onclick = () => {
  const before = document.title;
  $("paper").replaceChildren(makeScore());
  document.title = `${song.title} コード譜`; // PDF に保存するときのファイル名になる
  addEventListener("afterprint", () => { document.title = before; }, { once: true }); // 紙面は残す（iPhone では、印刷が終わる前に届くことがある）
  window.print();
};

/* ---------- 直す画面 ---------- */

let pick = null; // { beat, root, quality }  押さえる形の名前（カポや半音下げを反映した名前）で選ぶ

function openEditor(i) {
  media.currentTime = beatTime(i);
  const c = T.parse(T.transpose(edits.chords[i], shift()));
  pick = { beat: i, root: c ? c.root : null, quality: c ? c.quality : "" };
  let end = i + 1;
  while (end < edits.chords.length && edits.chords[end] === edits.chords[i]) end++;
  const b = barOf[i];
  $("ed-title").textContent = `${b + 1}小節の ${i - bars[b].start + 1}拍目を直す`;
  $("ed-run").textContent = `次のコードに変わるまで（${end - i}拍）`;
  $("ed-note").textContent = !shift() ? "" : acoustic() ? `カポ ${edits.capo} を付けて押さえる形の名前で選んでください。`
    : "半音下げチューニングで押さえる形の名前で選んでください。";
  $("ed-bar").hidden = edits.downbeats[i];
  $("editor").querySelector("[value=run]").checked = true;
  $("editor").returnValue = "cancel";
  drawEditor();
  $("editor").showModal();
  $("ed-roots").querySelector("[aria-pressed=true]").focus();
}

function drawEditor() {
  const key = (label, on, click) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("aria-pressed", on);
    b.onclick = () => { click(); drawEditor(); };
    return b;
  };
  const focus = document.activeElement?.closest?.(".keys") && [document.activeElement.parentElement.id, [...document.activeElement.parentElement.children].indexOf(document.activeElement)];
  $("ed-roots").replaceChildren(
    ...T.NOTES.map((n, r) => key(name(n), pick.root === r, () => { pick.root = r; })),
    key("コードなし", pick.root === null, () => { pick.root = null; }));
  $("ed-types").replaceChildren(...T.QUALITIES.map((q) =>
    key(TYPE_NAMES[q] ?? q.replace("b5", "♭5"), pick.root !== null && pick.quality === q, () => { pick.quality = q; pick.root ??= 0; })));
  if (focus) $(focus[0]).children[focus[1]]?.focus();
  const c = picked();
  $("ed-name").textContent = name(c);
  const s = T.fingering(c);
  $("ed-neck").replaceChildren(...(s ? [neck(s, name(c))] : []));
}
const picked = () => (pick.root === null ? "N" : T.NOTES[pick.root] + pick.quality);

$("editor").onclose = () => {
  const i = pick.beat, action = $("editor").returnValue;
  if (action === "ok") {
    const chords = [...edits.chords], old = chords[i], now = T.transpose(picked(), -shift());
    const whole = $("editor").querySelector("[value=run]").checked;
    for (let k = i; k < chords.length && (k === i || (whole && chords[k] === old)); k++) chords[k] = now;
    if (!same(chords, edits.chords)) change({ chords });
  }
  if (action === "bar") {
    const per = song.analysis.beatsPerBar;
    change({ downbeats: edits.downbeats.map((d, k) => (k < i ? d : (k - i) % per === 0)) });
  }
};

$("howto-neck").append(neck(T.fingering("F"), "F"));
showStart();
try {
  if (sessionStorage[UPDATED]) { $("start-status").textContent = "新しいバージョンになりました"; $("start-status").hidden = false; }
  delete sessionStorage[UPDATED];
} catch { /* 知らせが出ないだけ */ }
$("q").focus();
