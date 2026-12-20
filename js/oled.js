// OLED simulator: the robot's eyes drawn the way src/eyes.cpp draws them,
// at 128x64 and thresholded to one bit so it looks like the real panel.
// Faces use the same shape as the robot's "face" JSON (docs/CONFIG_PROTOCOL.md).

const eye = (w, h, r, dy) => ({ w, h, r, dy });
export const DEFAULT_FACES = {
  sleepy:  { left: eye(38, 10, 4, 8),  right: eye(38, 10, 4, 8),    lid: "none",  overlay: "none",     gaze: "calm",   blink: "slow" },
  normal:  { left: eye(36, 36, 8, 0),  right: eye(36, 36, 8, 0),    lid: "none",  overlay: "none",     gaze: "lively", blink: "normal" },
  curious: { left: eye(34, 34, 8, 0),  right: eye(42, 42, 10, -2),  lid: "none",  overlay: "none",     gaze: "lively", blink: "normal" },
  happy:   { left: eye(40, 34, 10, 0), right: eye(40, 34, 10, 0),   lid: "happy", overlay: "none",     gaze: "lively", blink: "normal" },
  sad:     { left: eye(36, 30, 8, 4),  right: eye(36, 30, 8, 4),    lid: "sad",   overlay: "none",     gaze: "lively", blink: "normal" },
  lost:    { left: eye(20, 20, 6, 6),  right: eye(20, 20, 6, 6),    lid: "none",  overlay: "question", gaze: "calm",   blink: "normal" },
};
export const DEFAULT_MOOD_LABELS = {
  sleepy: "Buồn ngủ", normal: "Bình thường", curious: "Tò mò", happy: "Vui", sad: "Buồn", lost: "Mất tín hiệu",
};

const W = 128, H = 64, BLINK_MS = 180;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (c, t, k) => c + (t - c) * k;
const KEYS = ["w", "h", "r", "dy"];

// One animation loop for every screen on the page.
const screens = new Set();
let running = false;
function tick(now) {
  for (const s of screens) s.frame(now);
  if (screens.size && !reduce) requestAnimationFrame(tick);
  else running = false;
}
function wake() {
  if (running || reduce) return;
  running = true;
  requestAnimationFrame(tick);
}

export class Oled {
  constructor(canvas, { faces = DEFAULT_FACES, gap = 52, mood = "normal", brightness = 255 } = {}) {
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    this.faces = structuredClone(faces);
    this.gap = gap;
    this.brightness = brightness;
    this.mood = this.faces[mood] ? mood : Object.keys(this.faces)[0];
    const f = this.faces[this.mood];
    this.cur = [f.left, f.right].map(e => KEYS.map(k => e[k]));
    this.look = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
    this.blinkStart = -1e9;
    this.nextBlink = 0;
    this.dbl = false;
    this.onFrame = null;   // hook, e.g. an auto mood cycle
    this.animate = true;   // false: no blink or gaze, to study a shape
    screens.add(this);
    wake();
    if (reduce) this.frame(performance.now(), true);
  }

  setFaces(faces) {
    this.faces = structuredClone(faces);
    if (!this.faces[this.mood]) this.mood = Object.keys(this.faces)[0];
    this.redraw();
  }
  setFace(id, face) {
    this.faces[id] = structuredClone(face);
    this.redraw();
  }
  setGap(px) { this.gap = px; this.redraw(); }
  setBrightness(v) { this.brightness = v; this.redraw(); }
  setMood(id) {
    if (!this.faces[id]) return;
    this.mood = id;
    this.redraw();
  }
  redraw() { if (reduce) this.frame(performance.now(), true); }
  destroy() { screens.delete(this); }

  // Integer maths as in Eyes::drawEye (src/eyes.cpp), so the shapes match.
  drawEye(cx, cy, s, open, left, f) {
    const c = this.ctx, idiv = (a, b) => Math.trunc(a / b);
    const w = Math.round(s[0]), h = Math.max(2, Math.round(s[1] * open));
    const x = cx - idiv(w, 2), y = cy - idiv(h, 2);
    const r = Math.min(Math.round(s[2]), idiv(Math.min(w, h), 2) - 1);
    c.fillStyle = "#fff";
    c.beginPath();
    if (r >= 1 && c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
    c.fill();
    if (h < 8) return;
    c.fillStyle = "#000";
    if (f.lid === "happy") {
      c.beginPath();
      c.ellipse(cx, y + h + idiv(h * 15, 100), idiv(w * 3, 4), idiv(h * 55, 100), 0, 0, Math.PI * 2);
      c.fill();
    } else if (f.lid === "sad") {
      const ox = left ? x - 1 : x + w, ix = left ? x + idiv(w * 6, 10) : x + w - idiv(w * 6, 10);
      c.beginPath();
      c.moveTo(ox, y - 1); c.lineTo(ix, y - 1); c.lineTo(ox, y + h / 2);
      c.fill();
    }
  }

  setAnimate(on) { this.animate = on; this.look = { x: 0, y: 0, tx: 0, ty: 0, next: 0 }; this.redraw(); }

  frame(now, still = false) {
    if (this.onFrame) this.onFrame(now);
    still = still || !this.animate;
    const f = this.faces[this.mood];
    if (!f) return;
    const target = [f.left, f.right];
    for (let i = 0; i < 2; i++)
      for (let k = 0; k < 4; k++)
        this.cur[i][k] = still ? target[i][KEYS[k]] : lerp(this.cur[i][k], target[i][KEYS[k]], .3);

    const calm = f.gaze === "calm", slow = f.blink === "slow", L = this.look;
    let open = 1;
    if (!still) {
      if (now >= L.next) {
        const ax = calm ? 10 : 20, ay = calm ? 3 : 8;
        L.tx = Math.round(rnd(-ax, ax));
        L.ty = Math.round(rnd(-ay, ay));
        if (Math.random() < .25) L.tx = L.ty = 0;
        L.next = now + (calm ? rnd(3000, 7000) : rnd(1200, 4000));
      }
      L.x = lerp(L.x, L.tx, .35);
      L.y = lerp(L.y, L.ty, .35);
      if (now >= this.nextBlink) {
        this.blinkStart = now;
        const gapMs = () => slow ? rnd(5000, 10000) : rnd(2500, 6000);
        if (this.dbl) { this.dbl = false; this.nextBlink = now + gapMs(); }
        else { this.dbl = !slow && Math.random() < .2; this.nextBlink = now + (this.dbl ? BLINK_MS + 80 : gapMs()); }
      }
      const bt = now - this.blinkStart;
      open = bt < BLINK_MS ? Math.abs(bt - BLINK_MS / 2) / (BLINK_MS / 2) : 1;
    }

    const c = this.ctx;
    c.fillStyle = "#000";
    c.fillRect(0, 0, W, H);
    const half = Math.trunc(this.gap / 2), lx = W / 2 - half + Math.trunc(L.x), rx = W / 2 + half + Math.trunc(L.x);
    this.drawEye(lx, H / 2 + Math.trunc(L.y + this.cur[0][3]), this.cur[0], open, true, f);
    this.drawEye(rx, H / 2 + Math.trunc(L.y + this.cur[1][3]), this.cur[1], open, false, f);
    if (f.overlay === "question") {
      c.fillStyle = "#fff";
      c.font = "bold 18px Georgia, serif";
      c.fillText("?", W / 2 - 5 + Math.trunc(L.x), 20 + Math.trunc(still ? 0 : 3 * Math.sin(now / 300)));
    }
    // One bit per pixel, tinted like a blue-white OLED; brightness dims the tint.
    const img = c.getImageData(0, 0, W, H), d = img.data;
    const k = .25 + .75 * Math.min(1, this.brightness / 255);
    const R = 0x8f * k, G = 0xe9 * k, B = 0xff * k;
    for (let p = 0; p < d.length; p += 4) {
      const on = d[p] > 110;
      d[p] = on ? R : 0; d[p + 1] = on ? G : 0; d[p + 2] = on ? B : 0; d[p + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }
}
