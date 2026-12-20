// OLED simulator: the robot's eyes drawn the way src/eyes.cpp draws them,
// at 128x64 and thresholded to one bit so it looks like the real panel.
// Faces use the same shape as the robot's "face" JSON (docs/CONFIG_PROTOCOL.md).

const eye = (w, h, r, dy) => ({ w, h, r, dy });
// Same key order as the robot's "get" (putMood in src/config_proto.cpp).
const X = { pupil: "none", mouth: "none", fx: "none" };
export const DEFAULT_FACES = {
  sleepy:  { left: eye(38, 10, 4, 8),  right: eye(38, 10, 4, 8),    lid: "none",  overlay: "none",     gaze: "calm",   blink: "slow", ...X },
  normal:  { left: eye(36, 36, 8, 0),  right: eye(36, 36, 8, 0),    lid: "none",  overlay: "none",     gaze: "lively", blink: "normal", ...X },
  curious: { left: eye(34, 34, 8, 0),  right: eye(42, 42, 10, -2),  lid: "none",  overlay: "none",     gaze: "lively", blink: "normal", ...X },
  happy:   { left: eye(40, 34, 10, 0), right: eye(40, 34, 10, 0),   lid: "happy", overlay: "none",     gaze: "lively", blink: "normal", ...X },
  sad:     { left: eye(36, 30, 8, 4),  right: eye(36, 30, 8, 4),    lid: "sad",   overlay: "none",     gaze: "lively", blink: "normal", ...X },
  lost:    { left: eye(20, 20, 6, 6),  right: eye(20, 20, 6, 6),    lid: "none",  overlay: "question", gaze: "calm",   blink: "normal", ...X },
};
export const DEFAULT_MOOD_LABELS = {
  sleepy: "Buồn ngủ", normal: "Bình thường", curious: "Tò mò", happy: "Vui", sad: "Buồn", lost: "Mất tín hiệu",
};

const W = 128, H = 64, BLINK_MS = 180;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (c, t, k) => c + (t - c) * k;
const KEYS = ["w", "h", "r", "dy"];

// ---- Pixel helpers: same integer maths as the ones in src/eyes.cpp.
const roundHalfUp = v => Math.floor(v + 0.5);
const halfWidth = (r, dy) => roundHalfUp(Math.sqrt(r * r - dy * dy));
const inHalf = (dy, half) => !((half > 0 && dy < 0) || (half < 0 && dy > 0));
const Z = ["#####", "...#.", "..#..", ".#...", "#####"];
const HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];
const TEAR = [".#.", ".#.", "###", "###", ".#."];
const BANG = ["###", "###", "###", "###", "###", "###", "...", "...", "###", "###"];
const SPARKLE = ["..#..", "..#..", "#####", "..#..", "..#.."];
const CAT_MOUTH = [[-7, -1], [-4, 2], [0, -1], [4, 2], [7, -1]];
const WAVE_MOUTH = [[-9, 0], [-6, -2], [-3, 0], [0, -2], [3, 0], [6, -2], [9, 0]];

class Px {
  constructor(ctx) { this.c = ctx; }
  color(on) { this.c.fillStyle = on ? "#fff" : "#000"; }
  plot(x, y) { if (x >= 0 && x < W && y >= 0 && y < H) this.c.fillRect(x, y, 1, 1); }
  hline(x, y, w) { for (let i = 0; i < w; i++) this.plot(x + i, y); }
  disc(cx, cy, r, half = 0) {
    for (let dy = -r; dy <= r; dy++) {
      if (!inHalf(dy, half)) continue;
      const hw = halfWidth(r, dy);
      this.hline(cx - hw, cy + dy, 2 * hw + 1);
    }
  }
  ring(cx, cy, r, half = 0) {
    for (let dy = -r; dy <= r; dy++) {
      if (!inHalf(dy, half)) continue;
      const ho = halfWidth(r, dy), hi = dy > -r && dy < r ? halfWidth(r - 1, dy) : -1;
      for (let x = -ho; x <= -hi - 1; x++) this.plot(cx + x, cy + dy);
      for (let x = hi + 1; x <= ho; x++) this.plot(cx + x, cy + dy);
    }
  }
  line(x0, y0, x1, y1) {
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.plot(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  polyline(ox, oy, pts) {
    for (let i = 0; i + 1 < pts.length; i++) this.line(ox + pts[i][0], oy + pts[i][1], ox + pts[i + 1][0], oy + pts[i + 1][1]);
  }
  bitmap(x, y, rows) {
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === "#") this.plot(x + i, y + j); });
  }
  pupil(p, cx, cy, w, h, lookX, lookY) {
    if (!p || p === "none" || h < 10) return;
    const idiv = (a, b) => Math.trunc(a / b), clampTo = (v, lim) => { lim = Math.max(0, lim); return Math.max(-lim, Math.min(lim, v)); };
    let ox = Math.trunc(lookX / 4), oy = Math.trunc(lookY / 4);
    this.color(false);
    if (p === "slit") {
      const sw = Math.max(2, idiv(w, 6)), sh = Math.max(4, idiv(h * 7, 10));
      ox = clampTo(ox, idiv(w, 2) - idiv(sw, 2) - 2);
      oy = clampTo(oy, idiv(h, 2) - idiv(sh, 2) - 1);
      const x = cx + ox - idiv(sw, 2), y = cy + oy - idiv(sh, 2);
      for (let j = 0; j < sh; j++) this.hline(x, y + j, sw);
      if (sw >= 3) {
        this.color(true);
        this.plot(x, y); this.plot(x + sw - 1, y); this.plot(x, y + sh - 1); this.plot(x + sw - 1, y + sh - 1);
      }
    } else {
      const pr = p === "dot" ? 2 : Math.max(2, idiv(Math.min(w, h) * 3, 10));
      ox = clampTo(ox, idiv(w, 2) - pr - 2);
      oy = clampTo(oy, idiv(h, 2) - pr - 2);
      this.disc(cx + ox, cy + oy, pr);
      if (pr >= 4) {   // catch light, so a big pupil does not read as a ring
        this.color(true);
        const hx = cx + ox - idiv(pr, 2), hy = cy + oy - idiv(pr, 2);
        this.plot(hx, hy); this.plot(hx + 1, hy); this.plot(hx, hy + 1); this.plot(hx + 1, hy + 1);
      }
    }
    this.color(true);
  }
  mouth(m, mx, my) {
    this.color(true);
    if (m === "cat") this.polyline(mx, my, CAT_MOUTH);
    else if (m === "smile") this.ring(mx, my - 4, 6, 1);
    else if (m === "open") this.disc(mx, my - 3, 6, 1);
    else if (m === "frown") this.ring(mx, my + 3, 6, -1);
    else if (m === "o") this.ring(mx, my, 3);
    else if (m === "wave") this.polyline(mx, my, WAVE_MOUTH);
  }
  fx(fx, t, tearX, tearY) {
    this.color(true);
    const d = (a, b) => Math.floor(a / b);
    if (fx === "zzz") {
      const n = 1 + (d(t, 500) % 3), pos = [[100, 20], [107, 13], [114, 6]];
      for (let i = 0; i < n; i++) this.bitmap(pos[i][0], pos[i][1], Z);
    } else if (fx === "heart") this.bitmap(112, 6 + roundHalfUp(2 * Math.sin(t / 250)), HEART);
    else if (fx === "tear") this.bitmap(tearX - 1, tearY + 1 + (d(t, 60) % 12), TEAR);
    else if (fx === "bang") this.bitmap(116, 4 + (d(t, 400) % 2), BANG);
    else if (fx === "sparkle") {
      if (d(t, 400) % 2 === 0) this.bitmap(6, 6, SPARKLE);
      else this.bitmap(117, 8, SPARKLE);
    }
  }
}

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
    this.px = new Px(this.ctx);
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
    this.px.pupil(f.pupil, cx, cy, w, h, this.look.x, this.look.y);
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

    const calm = f.gaze === "calm", slow = f.blink === "slow", wink = f.blink === "wink", L = this.look;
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
        if (wink) { this.dbl = false; this.nextBlink = now + rnd(2500, 5000); }
        else if (this.dbl) { this.dbl = false; this.nextBlink = now + gapMs(); }
        else { this.dbl = !slow && Math.random() < .2; this.nextBlink = now + (this.dbl ? BLINK_MS + 80 : gapMs()); }
      }
      const bt = now - this.blinkStart, ms = wink ? BLINK_MS * 2 : BLINK_MS;
      open = bt < ms ? Math.abs(bt - ms / 2) / (ms / 2) : 1;
    }

    const c = this.ctx;
    c.fillStyle = "#000";
    c.fillRect(0, 0, W, H);
    const half = Math.trunc(this.gap / 2), lx = W / 2 - half + Math.trunc(L.x), rx = W / 2 + half + Math.trunc(L.x);
    const ly = H / 2 + Math.trunc(L.y + this.cur[0][3]);
    this.drawEye(lx, ly, this.cur[0], wink ? 1 : open, true, f);
    this.drawEye(rx, H / 2 + Math.trunc(L.y + this.cur[1][3]), this.cur[1], open, false, f);
    this.px.mouth(f.mouth, W / 2 + Math.trunc(L.x / 2), 56 + Math.trunc(L.y / 4));
    const lw = Math.round(this.cur[0][0]), lh = Math.round(this.cur[0][1]);
    // Still pictures (previews) show a fixed frame of the animated extras.
    this.px.fx(f.fx, still ? 0 : Math.floor(now), lx - Math.trunc(lw / 4), ly + Math.trunc(lh / 2));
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
