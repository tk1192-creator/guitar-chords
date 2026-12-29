// ニコニコ動画の公式の埋め込みプレーヤーを、<audio> と同じように扱えるようにする（video.js のニコニコ動画版）。
// プレーヤーとは postMessage でやりとりする。時刻はミリ秒で、約 0.26 秒ごとに届く。速さは変えられない。

const ORIGIN = "https://embed.nicovideo.jp";
const PLAYING = 2, ENDED = 4; // プレーヤーの状態。1 は読み込み中、3 は停止
let count = 0;

/** box の中にプレーヤーを作る。on は { ready, play, pause, ended, seeked, error(文) } */
export class NicoVideo {
  #frame = document.createElement("iframe"); #name = `guitar-${++count}`; #on;
  #info = null; #state = 0;
  #paused = true;       // 位置を動かすと一瞬だけ「停止」が届くので、落ち着いてから変える
  #calm = 0; #late = 0; // 上の待ち時間と、読み込みの待ち時間
  #seen = { time: 0, at: 0, duration: 0 }; // 最後に届いた再生位置と、届いた時刻
  #goal = null;         // 移動先。届くまでの間は、移動先にいるとみなす
  #moved = -Infinity;   // 最後に移動を頼んだ時刻
  #start = null;        // 止まったままでは動かせないとき（再生前と、最後まで流した後）に選んだ位置。再生が始まったら動かす
  #begun = false; #wanted = false;

  constructor(box, id, on) {
    this.#on = on;
    Object.assign(this.#frame, { src: `${ORIGIN}/watch/${id.slice(5)}?jsapi=1&playerId=${this.#name}`, title: "ニコニコ動画のプレーヤー",
      allow: "autoplay; fullscreen; encrypted-media", referrerPolicy: "strict-origin-when-cross-origin" });
    addEventListener("message", this.#receive);
    box.replaceChildren(this.#frame);
    this.#late = setTimeout(() => on.error("動画を読み込めませんでした。削除されたか、ニコニコ動画の外での再生が許可されていない動画です。「別の曲を開く」から、同じ曲の別の動画を選んでください。"), 15000);
  }

  #send(eventName, data) {
    this.#frame.contentWindow?.postMessage({ eventName, data, playerId: this.#name, sourceConnectorType: 1 }, ORIGIN);
  }

  #receive = ({ origin, source, data: { eventName, data } = {} }) => {
    if (origin !== ORIGIN || source !== this.#frame.contentWindow) return;
    if (eventName === "loadComplete") {
      clearTimeout(this.#late);
      this.#info = data.videoInfo;
      if (this.#wanted) this.#send("play");
      this.#on.ready();
    } else if (eventName === "playerMetadataChange") {
      this.#seen = { time: (data.currentTime || 0) / 1000, at: performance.now(), duration: (data.duration || 0) / 1000 };
      // 再生が始まった直後の移動は無視されることがあるので、着くまで頼み直す
      if (this.#goal && !this.#near() && performance.now() - this.#moved > 400) this.#move(this.#goal.time);
      if (this.#paused) this.#on.seeked(); // 止まっている間に動画の側で動かしたときも、表示を変える
    } else if (eventName === "playerStatusChange") this.#change(data.playerStatus);
    else if (eventName === "error") {
      clearTimeout(this.#late);
      this.#on.error("この動画は、ここでは再生できません。削除されたか、ニコニコ動画の外での再生が許可されていません。「別の曲を開く」から、同じ曲の別の動画を選んでください。");
    }
  };

  #change(state) {
    this.#state = state;
    this.#seen.at = 0;
    if (state === PLAYING) {
      this.#begun = true;
      const start = this.#start;
      this.#start = null;
      if (start !== null) this.currentTime = start;
    }
    clearTimeout(this.#calm);
    const paused = state !== 1 && state !== PLAYING;
    const tell = () => {
      if (paused === this.#paused) return;
      this.#paused = paused;
      if (state === ENDED) this.#on.ended();
      else (paused ? this.#on.pause : this.#on.play)();
    };
    if (paused && state !== ENDED && performance.now() - this.#moved < 1000) this.#calm = setTimeout(tell, 300);
    else tell();
  }

  #near() { return Math.abs(this.#seen.time - this.#goal.time) < 0.7; }
  #move(time) {
    this.#moved = performance.now();
    this.#send("seek", { time: time * 1000 });
  }

  get ready() { return Boolean(this.#info); }
  get paused() { return this.#paused; }
  get duration() { return this.#seen.duration || this.#info?.lengthInSeconds || 0; }
  get title() { return this.#info?.title ?? ""; }

  get currentTime() {
    if (this.#start !== null) return this.#start;
    const now = performance.now(), { time, at } = this.#seen;
    if (this.#goal) {
      if (!this.#near() && now < this.#goal.until) return this.#goal.time;
      this.#goal = null;
    }
    // 位置はとびとびに届くので、届いてからの時間を足してなめらかにする
    return time + (this.#state === PLAYING && at ? Math.min(0.5, (now - at) / 1000) : 0);
  }
  set currentTime(t) {
    const time = Math.max(0, t);
    requestAnimationFrame(this.#on.seeked);
    if (!this.#begun || this.#state === ENDED) { this.#start = time; return; }
    this.#goal = { time, until: performance.now() + 3000 };
    this.#move(time);
  }

  set playbackRate(v) {} // 変えられない
  play() { this.#wanted = true; if (this.#info) this.#send("play"); }
  pause() { this.#wanted = false; if (this.#info) this.#send("pause"); }
  close() {
    clearTimeout(this.#calm);
    clearTimeout(this.#late);
    removeEventListener("message", this.#receive);
    this.#frame.remove();
    this.#paused = true;
  }
}
