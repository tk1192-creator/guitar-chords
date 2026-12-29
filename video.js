// YouTube の公式プレーヤー（IFrame Player API）を、<audio> と同じように扱えるようにする。
// 使うのは再生・停止・位置・速さだけ。音や映像の取り出しはしない。

let api = null;
function loadApi() {
  return api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { api = null; s.remove(); reject(new Error("YouTube につながりません。インターネットの接続を確かめてください。")); };
    document.head.append(s);
  });
}

const REASONS = {
  2: "動画の URL が正しくないようです。", 5: "この動画はブラウザで再生できませんでした。", 100: "動画が見つかりません。削除されたか、非公開になっています。",
};
const BLOCKED = "この動画は、YouTube の外での再生が許可されていません（投稿者の設定か年齢制限）。「別の曲を開く」から、同じ曲の別の動画を選んでください。";

/** box の中にプレーヤーを作る。on は { ready, play, pause, ended, seeked, error(文) } */
export class Video {
  #yt = null; #state = -1; #rate = 1; #closed = false;
  #seen = { time: 0, at: 0 }; // 最後に届いた再生位置と、届いた時刻
  #goal = null;               // 移動先。届くまでの間は、移動先にいるとみなす
  #begun = false;             // 一度でも再生したか
  #start = null;              // 再生する前に選んだ位置。YouTube は再生前に位置を動かすと勝手に再生を始めるので、再生まで待つ
  #seeked;
  #wanted = false;            // 読み込みが終わる前に「再生」を押した

  constructor(box, id, on) {
    this.#seeked = on.seeked;
    const place = document.createElement("div");
    box.replaceChildren(place);
    loadApi().then((YT) => {
      if (this.#closed) return;
      const player = new YT.Player(place, {
        width: "100%", height: "100%", videoId: id,
        // disablekb：動画を押した後にスペースキーを叩いても、動画が止まらないようにする
        playerVars: { origin: location.origin, playsinline: 1, disablekb: 1, rel: 0 },
        events: {
          onReady: () => { this.#yt = player; player.setPlaybackRate(this.#rate); if (this.#wanted) player.playVideo(); on.ready(); },
          onStateChange: (e) => {
            const before = this.paused;
            this.#state = e.data;
            this.#seen.at = 0;
            if (!this.#begun && (e.data === 1 || e.data === 3)) {
              this.#begun = true;
              if (this.#start !== null) this.currentTime = this.#start;
              this.#start = null;
            }
            if (e.data === 0) on.ended();
            else if (before !== this.paused) (this.paused ? on.pause : on.play)();
          },
          onError: (e) => on.error(REASONS[e.data] ?? BLOCKED),
        },
      });
    }).catch((e) => { if (!this.#closed) on.error(e.message); });
  }

  get ready() { return Boolean(this.#yt); }
  get paused() { return this.#state !== 1 && this.#state !== 3; } // 1 再生中、3 読み込み中
  get duration() { return this.#yt?.getDuration() || 0; }
  get title() { return this.#yt?.getVideoData?.()?.title ?? ""; }

  get currentTime() {
    if (this.#start !== null) return this.#start;
    if (!this.#yt) return 0;
    const now = performance.now(), raw = this.#yt.getCurrentTime() || 0;
    if (this.#goal) {
      if (Math.abs(raw - this.#goal.time) > 0.7 && now < this.#goal.until) return this.#goal.time;
      this.#goal = null;
    }
    // 位置はとびとびに届くので、届いてからの時間を足してなめらかにする
    if (raw !== this.#seen.time || !this.#seen.at) this.#seen = { time: raw, at: now };
    return raw + (this.#state === 1 ? Math.min(0.5, (now - this.#seen.at) / 1000) * this.#rate : 0);
  }
  set currentTime(t) {
    const time = Math.max(0, t);
    requestAnimationFrame(this.#seeked); // 止まっている間に動かしたときも、表示を変える
    if (!this.#begun) { this.#start = time; return; }
    this.#goal = { time, until: performance.now() + 3000 };
    this.#yt.seekTo(time, true);
  }

  set playbackRate(v) { this.#rate = v; this.#yt?.setPlaybackRate(v); }
  play() { this.#wanted = true; this.#yt?.playVideo(); }
  pause() { this.#wanted = false; this.#yt?.pauseVideo(); }
  close() { this.#closed = true; this.#yt?.destroy(); this.#yt = null; this.#state = -1; }
}
