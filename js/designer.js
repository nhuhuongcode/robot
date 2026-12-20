// Eye designer and face sets, in the "Biểu cảm" tab.
// Edits go to the robot live (set face, then preview so the robot shows the
// mood being edited); "Lưu vào robot" in the save bar keeps them.

import { Oled, DEFAULT_FACES } from "./oled.js";
import { PRESETS, normalizeFaces, sameFaces, toFile, fromFile, loadMine, saveMine } from "./faces.js";

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STYLE_KEYS = [["lid", "Mí mắt"], ["pupil", "Con ngươi"], ["mouth", "Miệng"], ["fx", "Hiệu ứng"],
  ["overlay", "Hình phụ"], ["gaze", "Cách nhìn"], ["blink", "Chớp mắt"]];
const SIDE_LABEL = { left: "Mắt trái", right: "Mắt phải", both: "Cả hai mắt" };

// ctx: { robot, getSchema, getValues, noteDirty, toast, viError, reloadValues,
//        setGap(px) (eye_gap param, sent by the params code), heroOled, heroMood(id) }
export function createDesigner(ctx) {
  let mood = "normal";
  let linked = true;
  let screen = null;
  let minis = [];
  let flushTimer = 0, lastPreview = 0;

  const schema = () => ctx.getSchema();
  const values = () => ctx.getValues();
  const fields = () => schema().face?.fields || [];
  const defaults = () => ({ ...DEFAULT_FACES, ...(schema().face?.defaults || {}) });
  const gapParam = () => schema().params.find(p => p.key === "eye_gap");
  const moodLabel = id => schema().moods.find(m => m.id === id)?.label || id;
  const cur = () => values().face[mood];

  /* ---------------------------------------------------------- render ---- */
  function render() {
    if (!screen) {
      screen = new Oled($("#dzOled"));
      screen.setAnimate($("#dzAnimate").checked);
    }
    if (!values().face[mood]) mood = schema().moods[0].id;
    screen.setFaces(values().face);
    screen.setGap(values().params.eye_gap ?? 52);
    screen.setMood(mood);
    const f = cur();
    linked = sameEye(f.left, f.right) && linked;
    $("#dzLink").checked = linked;
    $("#dzMoods").innerHTML = schema().moods.map(m =>
      `<button class="chip" type="button" data-dz-mood="${m.id}" aria-pressed="${m.id === mood}">${esc(m.label)}${
        sameFaces(values().face[m.id], defaults()[m.id]) ? "" : ' <span class="dot-changed" title="Đã chỉnh">•</span>'}</button>`).join("");
    $("#dzTitle").textContent = "Đang chỉnh: " + moodLabel(mood);
    renderEyes();
    renderStyle();
    renderGap();
    $("#dzReset").disabled = sameFaces(f, defaults()[mood]);
  }

  const sameEye = (a, b) => fields().every(k => a[k.key] === b[k.key]);

  function slider(side, fdef, v) {
    const id = `dz_${side}_${fdef.key}`;
    return `<div class="dz-field"><label for="${id}">${esc(fdef.label)}</label>
      <input type="range" min="${fdef.min}" max="${fdef.max}" step="1" value="${v}" data-side="${side}" data-k="${fdef.key}" aria-label="${esc(SIDE_LABEL[side])}: ${esc(fdef.label)}">
      <input type="number" id="${id}" min="${fdef.min}" max="${fdef.max}" step="1" value="${v}" data-side="${side}" data-k="${fdef.key}"></div>`;
  }
  function renderEyes() {
    const f = cur();
    const sides = linked ? ["both"] : ["left", "right"];
    $("#dzEyes").innerHTML = sides.map(side => {
      const src = side === "right" ? f.right : f.left;
      return `<fieldset class="dz-eye"><legend>${SIDE_LABEL[side]}</legend>${fields().map(fd => slider(side, fd, src[fd.key])).join("")}</fieldset>`;
    }).join("");
  }
  function renderStyle() {
    const f = cur();
    // Older firmware has no pupil/mouth/fx options: those selects are left out.
    $("#dzStyle").innerHTML = STYLE_KEYS.filter(([k]) => schema().face?.[k]?.length).map(([k, label]) => {
      const opts = schema().face[k];
      return `<label class="dz-field sel"><span>${label}</span><select data-style="${k}">${opts.map(o =>
        `<option value="${esc(o.value)}" ${o.value === f[k] ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>`;
    }).join("");
  }
  function renderGap() {
    const p = gapParam();
    if (!p) { $("#dzGap").innerHTML = ""; return; }
    const v = values().params.eye_gap;
    $("#dzGap").innerHTML = `<div class="dz-field"><label for="dz_gap">${esc(p.label)}</label>
      <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${v}" data-gap aria-label="${esc(p.label)}">
      <input type="number" id="dz_gap" min="${p.min}" max="${p.max}" step="${p.step}" value="${v}" data-gap></div>`;
  }

  /* --------------------------------------------------------- editing ---- */
  function showLocal() {
    screen.setFace(mood, cur());
    ctx.heroOled.setFace(mood, cur());
    ctx.heroMood(mood);
  }
  function schedule(ms = 250) {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => flush().catch(e => ctx.toast(ctx.viError(e), true)), ms);
  }
  async function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    const r = await ctx.robot.call("set", { face: { [mood]: cur() } });
    ctx.noteDirty(r);
    if (r.errors) ctx.toast("Robot không nhận: " + Object.keys(r.errors).join(", "), true);
    // Keep the robot showing what is being edited, without flooding the link.
    if (Date.now() - lastPreview > 2500) {
      lastPreview = Date.now();
      await ctx.robot.call("preview", { mood, ms: 8000 });
    }
    $("#dzReset").disabled = sameFaces(cur(), defaults()[mood]);
  }

  function setEye(side, key, raw, { skipRange = false } = {}) {
    const fd = fields().find(x => x.key === key);
    const v = Math.min(fd.max, Math.max(fd.min, Math.round(Number(raw))));
    const f = cur();
    for (const s of side === "both" ? ["left", "right"] : [side]) f[s][key] = v;
    document.querySelectorAll(`#dzEyes [data-side="${side}"][data-k="${key}"]`).forEach(i => {
      if (!(skipRange && i.type === "range")) i.value = v;
    });
    showLocal();
    schedule();
  }

  function onEyesInput(e) {
    const { side, k } = e.target.dataset;
    if (!side) return;
    if (e.type === "input" && e.target.type === "number") return;   // wait for change
    if (e.target.value === "") return;
    setEye(side, k, e.target.value, { skipRange: e.type === "input" });
  }
  $("#dzEyes").addEventListener("input", onEyesInput);
  $("#dzEyes").addEventListener("change", onEyesInput);

  $("#dzStyle").addEventListener("change", e => {
    const k = e.target.dataset.style;
    if (!k) return;
    cur()[k] = e.target.value;
    showLocal();
    lastPreview = 0;   // show the change on the robot right away
    schedule(0);
  });

  function onGap(e) {
    if (!("gap" in e.target.dataset) || e.target.value === "") return;
    if (e.type === "input" && e.target.type === "number") return;
    const v = ctx.setGap(e.target.value);       // clamps, updates params tab and both screens
    document.querySelectorAll("#dzGap [data-gap]").forEach(i => { if (!(e.type === "input" && i.type === "range")) i.value = v; });
    screen.setGap(v);
  }
  $("#dzGap").addEventListener("input", onGap);
  $("#dzGap").addEventListener("change", onGap);

  $("#dzLink").addEventListener("change", e => {
    linked = e.target.checked;
    if (linked) {   // right eye follows the left one
      const f = cur();
      f.right = { ...f.left };
      showLocal();
      schedule(0);
    }
    renderEyes();
  });
  $("#dzAnimate").addEventListener("change", e => screen.setAnimate(e.target.checked));
  $("#dzMoods").addEventListener("click", e => {
    const b = e.target.closest("[data-dz-mood]");
    if (!b) return;
    if (flushTimer) flush().catch(() => {});
    mood = b.dataset.dzMood;
    linked = true;
    render();
    ctx.heroMood(mood);
    lastPreview = 0;
    preview();
  });
  async function preview() {
    lastPreview = Date.now();
    try { await ctx.robot.call("preview", { mood, ms: 8000 }); } catch (e) { ctx.toast(ctx.viError(e), true); }
  }
  $("#dzPreview").addEventListener("click", preview);
  $("#dzReset").addEventListener("click", async () => {
    values().face[mood] = structuredClone(defaults()[mood]);
    linked = true;
    render();
    showLocal();
    lastPreview = 0;
    await flush().catch(e => ctx.toast(ctx.viError(e), true));
    ctx.toast(`Đã đặt lại "${moodLabel(mood)}". Bấm Lưu vào robot để giữ.`);
  });

  /* ------------------------------------------------------- face sets ---- */
  function presetList() {
    const def = PRESETS[0];
    return PRESETS.map(p => p === def
      ? { ...p, gap: gapParam()?.default ?? p.gap, faces: defaults() }
      : p);
  }
  function setCard(set, idx, mine) {
    return `<div class="preset${mine ? " mine" : ""}">
      <div class="screen mini"><canvas class="oled" data-mini="${idx}"></canvas></div>
      <div class="preset-body"><b>${esc(set.name)}</b><span>${esc(set.desc || (set.date ? "Lưu ngày " + set.date : ""))}</span></div>
      <div class="row">
        <button class="btn primary small" type="button" data-apply="${idx}">Dùng bộ này</button>
        ${mine ? `<button class="btn ghost small danger" type="button" data-del="${idx}" aria-label="Xoá ${esc(set.name)}">Xoá</button>` : ""}
      </div></div>`;
  }
  let sets = [];
  function renderSets() {
    minis.forEach(m => m.destroy());
    minis = [];
    const mine = loadMine();
    sets = [...presetList(), ...mine.map(m => ({ ...m, mine: true }))];
    $("#presetList").innerHTML = sets.filter(s => !s.mine).map(s => setCard(s, sets.indexOf(s), false)).join("");
    $("#myPresets").innerHTML = mine.length
      ? sets.filter(s => s.mine).map(s => setCard(s, sets.indexOf(s), true)).join("")
      : `<p class="muted">Chưa có. Chỉnh mắt xong, bấm "Lưu bộ hiện tại" để giữ lại trong trình duyệt này, hoặc "Xuất file" để mang sang máy khác.</p>`;
    const order = ["normal", "happy", "curious", "sad", "sleepy", "lost"];
    document.querySelectorAll("canvas[data-mini]").forEach((cv, n) => {
      const s = sets[+cv.dataset.mini];
      const o = new Oled(cv, { faces: { ...DEFAULT_FACES, ...s.faces }, gap: s.gap || 52, mood: "normal" });
      let i = 0, next = performance.now() + 1500 + n * 400;
      o.onFrame = now => { if (now >= next) { o.setMood(order[++i % order.length]); next = now + 2200; } };
      minis.push(o);
    });
  }

  async function applySet(set, label) {
    const base = structuredClone(values().face);
    const { faces, problems } = normalizeFaces(set.faces, base, schema());
    const p = gapParam();
    const args = { face: faces };
    if (p && set.gap) args.params = { eye_gap: Math.min(p.max, Math.max(p.min, Math.round(set.gap))) };
    const r = await ctx.robot.call("set", args);
    ctx.noteDirty(r);
    await ctx.reloadValues();
    render();
    lastPreview = 0;
    preview();
    const unsupported = problems.filter(t => t.includes("chưa hỗ trợ")).length;
    const fixed = problems.length - unsupported;
    const warn = (fixed ? ` Đã sửa ${fixed} giá trị ngoài giới hạn.` : "") +
      (unsupported ? " Robot chưa có con ngươi, miệng, hiệu ứng hay nháy một mắt: hãy cập nhật firmware." : "");
    ctx.toast(`Đã dùng bộ "${label}".${warn} Bấm Lưu vào robot để giữ.`, false);
    return problems;
  }

  $("#facesets").addEventListener("click", async e => {
    const a = e.target.closest("[data-apply]"), d = e.target.closest("[data-del]");
    try {
      if (a) {
        const s = sets[+a.dataset.apply];
        await applySet(s, s.name);
      } else if (d) {
        const s = sets[+d.dataset.del];
        if (!confirm(`Xoá bộ "${s.name}" khỏi trình duyệt này?`)) return;
        saveMine(loadMine().filter(m => !(m.name === s.name && m.date === s.date)));
        renderSets();
      }
    } catch (ex) { ctx.toast(ctx.viError(ex), true); }
  });

  $("#btnSaveSet").addEventListener("click", () => {
    const name = (prompt("Đặt tên cho bộ biểu cảm này:", "Bộ của tôi") || "").trim().slice(0, 40);
    if (!name) return;
    const list = loadMine().filter(m => m.name !== name);
    list.push({ name, gap: values().params.eye_gap, faces: structuredClone(values().face), date: new Date().toISOString().slice(0, 10) });
    saveMine(list);
    renderSets();
    ctx.toast(`Đã lưu bộ "${name}" trong trình duyệt.`);
  });

  $("#btnExport").addEventListener("click", () => {
    const text = toFile(ctx.robot.name, values().params.eye_gap, values().face);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = `bieu-cam-${ctx.robot.name.toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $("#btnImport").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 100_000) throw new Error("File quá lớn.");
      const set = fromFile(await file.text());
      await applySet(set, set.name);
    } catch (ex) { ctx.toast(ex.message || ctx.viError(ex), true); }
  });

  return {
    render() { render(); renderSets(); },
    refresh: render,      // after values change elsewhere (revert, defaults)
    flushPending: () => (flushTimer ? flush() : Promise.resolve()),
    cancelPending() { clearTimeout(flushTimer); flushTimer = 0; },
  };
}
