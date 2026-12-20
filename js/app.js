// Robot config page: connect over Web Bluetooth, pair with the OLED code,
// give WiFi to the brain and the node, and edit every setting the firmware
// describes in its schema. The page has no list of settings of its own: a
// new parameter in the firmware shows up here without a page change.

import { Robot, RobotError } from "./robot.js";
import { Oled, DEFAULT_FACES, DEFAULT_MOOD_LABELS } from "./oled.js";
import { createDesigner } from "./designer.js";

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const utf8len = s => new TextEncoder().encode(s).length;

const robot = new Robot();
let schema = null;          // schema reply
let values = null;          // get reply: params, face, map
let dirty = false;
let userClosing = false;
let lostReason = "";
let manifest = null;
let activeTab = "wifi";

/* ------------------------------------------------------------ messages ---- */
// Firmware errors are short English strings; show them in Vietnamese.
const ERRORS = [
  [/^the node needs a WPA password/, "Node cần mạng có mật khẩu WPA dài 8–63 ký tự."],
  [/^no wire to the node/, "Bộ não chưa nối dây sang node (GPIO16 của node)."],
  [/^node does not answer/, "Node không trả lời: kiểm tra dây nối sang GPIO16 của node và firmware node có patch 0004."],
  [/^no answer to CONFIG/, "Node không xác nhận cấu hình WiFi."],
  [/^node did not come back/, "Node không quay lại sau khi khởi động: sai mật khẩu hoặc sóng yếu?"],
  [/^bad HELLO reply/, "Node trả lời sai định dạng."],
  [/^ssid must be/, "Tên mạng phải dài 1–32 byte."],
  [/^password has control/, "Mật khẩu có ký tự điều khiển."],
  [/^bad ssid or password/, "Tên mạng hoặc mật khẩu không hợp lệ."],
  [/^cannot decrypt pass_enc/, "Robot không giải mã được mật khẩu. Hãy kết nối lại rồi thử lần nữa."],
  [/^target must be/, "Đích gửi không hợp lệ."],
  [/^wifi not connected/, "Bộ não chưa có WiFi. Cấp WiFi ở thẻ WiFi trước."],
  [/^already running/, "Robot đang cập nhật rồi."],
  [/^bad url|^bad sha256/, "Thông tin bản phát hành không hợp lệ."],
  [/^no OTA partition/, "Robot chưa có phân vùng OTA: cần nạp firmware 0.6 trở lên qua USB một lần."],
  [/^no memory/, "Robot thiếu bộ nhớ để cập nhật. Khởi động lại robot rồi thử lại."],
  [/^sha256 mismatch/, "File tải về không khớp SHA-256 nên đã bị bỏ."],
  [/^download stalled|^download incomplete/, "Tải firmware bị gián đoạn. Kiểm tra WiFi của robot rồi thử lại."],
  [/^http \d+/, "Máy chủ trả lỗi khi tải firmware (không tìm thấy file?)."],
  [/^no room for image/, "Firmware lớn hơn phân vùng OTA của robot."],
  [/^flash write failed/, "Ghi flash lỗi khi cập nhật."],
  [/^not paired/, "Chưa ghép nối với robot."],
  [/^node does not answer settings|^node ignored the update|^node does not know this command/,
    "Node không trả lời lệnh này. Node cần firmware có bản vá 0005: nạp node qua cáp USB (mục Nạp firmware qua cáp USB bên dưới)."],
  [/^node not back after the change/, "Node không quay lại sau khi đổi thông số. Kiểm tra nguồn của node rồi bấm Đọc lại."],
  [/^node not back after the update/, "Node chưa quay lại sau khi cập nhật. Đợi một phút rồi bấm Đọc lại; nếu vẫn không được, nạp node qua cáp USB."],
  [/^node update stalled/, "Node tải firmware bị đứng. Kiểm tra WiFi của node rồi thử lại."],
  [/^node update failed: no_wifi/, "Node chưa có WiFi. Cấp WiFi cho node ở thẻ WiFi trước."],
  [/^node update failed: sha256_mismatch/, "File node tải về không khớp SHA-256 nên đã bị bỏ. Node vẫn chạy bản cũ."],
  [/^node update failed: http_\d+/, "Máy chủ trả lỗi khi node tải firmware (không tìm thấy file?)."],
  [/^node update failed: (connect|read|incomplete)/, "Node không tải được firmware: mạng bị gián đoạn hoặc không tới được máy chủ."],
  [/^node update failed: too_big/, "Firmware lớn hơn phân vùng OTA của node."],
  [/^node update failed: (busy|ota_running)/, "Node đang cập nhật rồi."],
  [/^node update failed: (no_ota_partition|set_boot|image_invalid)/, "Node không ghi được bản mới. Nạp node qua cáp USB."],
  [/^node rejected/, "Node không nhận thông số này."],
  [/^node WiFi setup in progress/, "Node đang nhận WiFi, đợi xong rồi thử lại."],
  [/^node busy/, "Node đang đổi thông số hoặc cập nhật, đợi xong rồi thử lại."],
  [/^node has no OTA slot/, "Node chưa có phân vùng OTA: nạp node qua cáp USB một lần."],
  [/^no answer to the settings change/, "Node không xác nhận thay đổi."],
  [/^url must be https/, "Bản phát hành của node phải tải qua https."],
  [/^busy$/, "Robot đang bận việc khác, thử lại sau giây lát."],
  [/^scan failed/, "Robot quét WiFi không được. Thử lại."],
];
function viError(e) {
  const msg = e instanceof Error ? e.message : String(e);
  for (const [re, vi] of ERRORS) if (re.test(msg)) return vi;
  return msg;
}

let toastTimer = 0;
function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("bad", bad);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), bad ? 6000 : 3500);
}

function show(view) {
  $$("#app [data-view]").forEach(el => (el.hidden = el.dataset.view !== view));
  const on = view === "ready";
  const badge = $("#heroBadge");
  badge.classList.toggle("on", on);
  badge.lastChild.textContent = on ? "Đã kết nối " + robot.name : "Bản thử nghiệm";
  $("#heroCta").textContent = on ? "Mở bảng cấu hình" : "Kết nối robot";
  if (!on) {
    $("#saveBar").hidden = true;
    document.body.classList.remove("has-savebar");
  }
}
function busy(title, sub = "") {
  $("#busyTitle").textContent = title;
  $("#busySub").textContent = sub;
  show("busy");
}

/* --------------------------------------------------------- hero screen ---- */
const oled = new Oled($("#oled"));
let moodLabels = { ...DEFAULT_MOOD_LABELS };
let autoCycle = true, nextAuto = 0, autoIdx = 0;
const cycle = ["normal", "curious", "happy", "normal", "sad", "sleepy", "lost"];
oled.onFrame = now => {
  if (!autoCycle || now < nextAuto) return;
  setHeroMood(cycle[autoIdx++ % cycle.length]);
  nextAuto = now + 3200;
};
function setHeroMood(id) {
  oled.setMood(id);
  $$("#moods button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === id)));
}
function renderHeroChips() {
  $("#moods").innerHTML = Object.keys(oled.faces)
    .map(id => `<button type="button" data-m="${id}" aria-pressed="${id === oled.mood}">${esc(moodLabels[id] || id)}</button>`).join("");
}
$("#moods").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  autoCycle = false;
  setHeroMood(b.dataset.m);
  if (robot.connected && robot.paired) previewOnRobot(b.dataset.m);
});
renderHeroChips();

/* ---------------------------------------------------------- connecting ---- */
async function initSupport() {
  const box = $("#bleCheck"), txt = $("#bleText"), btn = $("#btnConnect");
  if (!Robot.supported()) {
    box.classList.add("no");
    txt.textContent = window.isSecureContext
      ? "Trình duyệt này chưa hỗ trợ Web Bluetooth. Hãy dùng Chrome hoặc Edge trên máy tính, hoặc Chrome trên Android. iPhone và iPad chưa dùng được."
      : "Trang phải mở qua https để dùng Bluetooth.";
    return;
  }
  let available = true;
  try { available = await navigator.bluetooth.getAvailability(); } catch {}
  box.classList.add(available ? "ok" : "no");
  txt.textContent = available
    ? "Trình duyệt hỗ trợ Web Bluetooth, sẵn sàng kết nối."
    : "Trình duyệt hỗ trợ Web Bluetooth nhưng Bluetooth của máy đang tắt. Bật Bluetooth rồi bấm kết nối.";
  btn.disabled = false;
}

async function chooseAndConnect() {
  $("#connectErr").hidden = true;
  try {
    await robot.choose();
  } catch (e) {
    if (e.name === "NotFoundError" || e.name === "AbortError") return;   // chooser closed
    $("#connectErr").textContent = "Không mở được Bluetooth: " + e.message;
    $("#connectErr").hidden = false;
    return;
  }
  await startSession();
}

async function startSession() {
  userClosing = false;
  lostReason = "";
  busy("Đang kết nối với " + robot.name + "…", "Robot sẽ hiện mã 6 số trên màn hình.");
  try {
    const hello = await robot.connect();
    if (hello.pair?.required && !hello.pair.paired) {
      $("#pairSub").textContent = `Robot ${robot.name} đang hiện 6 chữ số trên màn hình. Nhập mã đó vào đây.`;
      $("#pairErr").hidden = true;
      $("#pairCode").value = "";
      show("pair");
      $("#pairCode").focus();
    } else {
      await afterPaired();
    }
  } catch (e) {
    connectFailed("Không kết nối được với " + robot.name + ": " + viError(e) +
      ". Robot chỉ chờ kết nối 3 phút sau khi bật, hoặc sau khi giữ cảm ứng 5 giây.");
  }
}

// Shows the "lost" view with a reason, whether or not the link was up.
function connectFailed(reason) {
  lostReason = reason;
  robot.disconnect();
  $("#lostSub").textContent = reason;
  show("lost");
}

$("#btnConnect").addEventListener("click", chooseAndConnect);
$("#btnOther").addEventListener("click", chooseAndConnect);
$("#btnReconnect").addEventListener("click", () => (robot.device ? startSession() : chooseAndConnect()));

$("#pairCode").addEventListener("input", e => {
  const d = e.target.value.replace(/\D/g, "").slice(0, 6);
  e.target.value = d.length > 3 ? d.slice(0, 3) + " " + d.slice(3) : d;
});
$("#pairForm").addEventListener("submit", async e => {
  e.preventDefault();
  const code = $("#pairCode").value.replace(/\D/g, "");
  const err = $("#pairErr");
  if (code.length !== 6) {
    err.textContent = "Mã gồm đúng 6 chữ số.";
    err.hidden = false;
    return;
  }
  $("#btnPair").disabled = true;
  err.hidden = true;
  try {
    await robot.pair(code);
    await afterPaired();
  } catch (ex) {
    const r = ex instanceof RobotError ? ex.reply : {};
    if (r.error === "wrong code") {
      const left = r.attempts_left ?? 0;
      if (left > 0) {
        err.textContent = `Sai mã. Còn ${left} lần thử.`;
      } else {
        lostReason = "Sai mã 5 lần nên robot đã ngắt kết nối. Bấm kết nối lại để nhận mã mới.";
        err.textContent = lostReason;
      }
    } else if (r.error === "locked") {
      err.textContent = "Robot đã khoá phiên này vì sai mã nhiều lần. Kết nối lại để nhận mã mới.";
    } else {
      err.textContent = viError(ex);
    }
    err.hidden = false;
    $("#pairCode").value = "";
    $("#pairCode").focus();
  } finally {
    $("#btnPair").disabled = false;
  }
});
$("#btnPairCancel").addEventListener("click", () => {
  userClosing = true;
  robot.disconnect();
  show("intro");
});
$("#btnDisconnect").addEventListener("click", () => {
  userClosing = true;
  robot.disconnect();
  show("intro");
});

robot.addEventListener("disconnected", () => {
  stopPolling();
  if (userClosing) return show("intro");
  $("#lostSub").textContent = lostReason || "Robot đã ngắt kết nối hoặc ra ngoài tầm Bluetooth.";
  show("lost");
});

async function afterPaired() {
  busy("Đang tải cấu hình…", "Đọc danh sách thông số từ robot.");
  try {
    schema = await robot.call("schema", {}, 15000);
    values = await robot.call("get", {}, 10000);
  } catch (e) {
    return connectFailed("Không đọc được cấu hình từ robot: " + viError(e));
  }
  dirty = !!values.dirty;
  moodLabels = Object.fromEntries((schema.moods || []).map(m => [m.id, m.label]));
  $("#robotName").textContent = robot.name;
  $("#robotMeta").textContent = ` · firmware ${robot.info.fw} · ${boardLabel(robot.info.board)}`;
  applyFacesToHero();
  renderParams();
  renderMoods();
  nodeCfg = null; nodeEdit = {}; nodeErr = "";
  renderOta();
  renderNode();
  renderNodeOta();
  show("ready");
  designer.render();
  updateSaveBar();
  selectTab(activeTab);
  refreshWifi().catch(() => {});
  startPolling();
  toast("Đã kết nối " + robot.name);
}

function boardLabel(b) {
  return manifest?.boards?.[b]?.label || ({ esp32: "ESP32", esp32s3: "ESP32-S3" }[b] || b);
}

/* -------------------------------------------------------------- tabs ---- */
function selectTab(id) {
  activeTab = id;
  $$(".tabs [data-tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === id)));
  $$("[data-panel]").forEach(p => (p.hidden = p.dataset.panel !== id));
  if (id === "status") pollStatus();
  if (id === "update") { renderOta(); renderNodeOta(); }
  if ((id === "params" && advBox.checked) || id === "update") maybeReadNode();
}
$(".tabs").addEventListener("click", e => {
  const b = e.target.closest("[data-tab]");
  if (b) selectTab(b.dataset.tab);
});

const advBox = $("#advanced");
advBox.checked = localStorage.getItem("robot.advanced") === "1";
document.body.classList.toggle("advanced", advBox.checked);
advBox.addEventListener("change", () => {
  document.body.classList.toggle("advanced", advBox.checked);
  localStorage.setItem("robot.advanced", advBox.checked ? "1" : "0");
  if (schema) renderOta();
  if (schema && activeTab === "params" && advBox.checked) maybeReadNode();
});

/* ------------------------------------------------------- save / revert ---- */
function updateSaveBar() {
  const show = dirty && robot.connected;
  $("#saveBar").hidden = !show;
  document.body.classList.toggle("has-savebar", show);
}
function noteDirty(reply) {
  if (reply && "dirty" in reply) {
    dirty = !!reply.dirty;
    updateSaveBar();
  }
}
async function reloadValues() {
  values = await robot.call("get", {}, 10000);
  noteDirty(values);
  applyFacesToHero();
  renderParams();
  renderMoods();
  designer.refresh();
}
$("#btnSave").addEventListener("click", async () => {
  try {
    await flushParams();
    await designer.flushPending();
    noteDirty(await robot.call("save"));
    toast("Đã lưu vào robot.");
  } catch (e) { toast(viError(e), true); }
});
$("#btnRevert").addEventListener("click", async () => {
  try {
    clearTimeout(flushTimer);
    pendingParams = {};
    designer.cancelPending();
    await robot.call("revert");
    await reloadValues();
    toast("Đã quay về thông số đã lưu.");
  } catch (e) { toast(viError(e), true); }
});
$("#btnDefaults").addEventListener("click", async () => {
  if (!confirm("Đưa mọi thông số, hình dạng mắt và biểu cảm về mặc định? Cần bấm Lưu để giữ lại.")) return;
  try {
    clearTimeout(flushTimer);
    pendingParams = {};
    designer.cancelPending();
    await robot.call("defaults");
    await reloadValues();
    toast("Đã về mặc định. Bấm Lưu vào robot để giữ.");
  } catch (e) { toast(viError(e), true); }
});

/* ------------------------------------------------------------ params ---- */
const decimals = step => {
  const s = String(step);
  return s.includes(".") ? s.split(".")[1].length : 0;
};
function clampParam(p, v) {
  v = Math.min(p.max, Math.max(p.min, Number(v)));
  if (p.step > 0) v = p.min + Math.round((v - p.min) / p.step) * p.step;
  return Number(v.toFixed(decimals(p.step)));
}
function fmt(p, v) {
  if (p.type === "bool") return v ? "Bật" : "Tắt";
  if (p.type === "enum") return p.options.find(o => o.value === v)?.label ?? v;
  const d = decimals(p.step);
  return Number(v).toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d }) + (p.unit ? " " + p.unit : "");
}

function paramControl(p, v, prefix = "p_") {
  const id = prefix + p.key;
  if (p.type === "bool")
    return `<label class="switch"><input type="checkbox" id="${id}" data-key="${p.key}" ${v ? "checked" : ""}><span class="track"></span><span>${v ? "Bật" : "Tắt"}</span></label>`;
  if (p.type === "enum")
    return `<select id="${id}" data-key="${p.key}">${p.options.map(o =>
      `<option value="${esc(o.value)}" ${o.value === v ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;
  return `<input type="range" data-key="${p.key}" min="${p.min}" max="${p.max}" step="${p.step || "any"}" value="${v}" aria-label="${esc(p.label)}">
    <input type="number" id="${id}" data-key="${p.key}" min="${p.min}" max="${p.max}" step="${p.step || "any"}" value="${v}">
    <span class="unit">${esc(p.unit || "")}</span>`;
}

function renderParams() {
  const host = $("#paramGroups");
  const out = [];
  for (const g of schema.groups) {
    const ps = schema.params.filter(p => p.group === g.id);
    if (!ps.length) continue;
    const allAdv = ps.every(p => p.level !== "basic");
    out.push(`<div class="card group${allAdv ? " adv-only" : ""}" data-group="${g.id}"><h3>${esc(g.label)}</h3>`);
    for (const p of ps) {
      const v = values.params[p.key];
      const changed = v !== p.default;
      out.push(`<div class="param${p.level !== "basic" ? " adv-only" : ""}${changed ? " changed" : ""}" data-param="${p.key}">
        <div><label class="name" for="p_${p.key}">${esc(p.label)}</label>${p.level !== "basic" ? '<span class="badge-adv">Nâng cao</span>' : ""}
          ${p.help ? `<div class="help">${esc(p.help)}</div>` : ""}
          <div class="def">Mặc định: ${esc(fmt(p, p.default))}${changed ? ` · <button type="button" data-reset="${p.key}">Đặt lại</button>` : ""}</div></div>
        <div class="ctl">${paramControl(p, v)}</div></div>`);
    }
    out.push("</div>");
  }
  host.innerHTML = out.join("");
}

const paramDef = key => schema.params.find(p => p.key === key);
let pendingParams = {}, flushTimer = 0;

function setParamLocal(key, v, { fromRange = false } = {}) {
  const p = paramDef(key);
  if (p.type === "number") v = clampParam(p, v);
  values.params[key] = v;
  const row = $(`[data-param="${key}"]`);
  if (row) {
    if (p.type === "number") {
      row.querySelectorAll("input").forEach(i => { if (!(fromRange && i.type === "range")) i.value = v; });
    }
    if (p.type === "bool") row.querySelector(".switch span:last-child").textContent = v ? "Bật" : "Tắt";
    const changed = v !== p.default;
    row.classList.toggle("changed", changed);
    row.querySelector(".def").innerHTML = `Mặc định: ${esc(fmt(p, p.default))}${changed ? ` · <button type="button" data-reset="${key}">Đặt lại</button>` : ""}`;
  }
  if (key === "bright") oled.setBrightness(v);
  if (key === "eye_gap") oled.setGap(v);
  pendingParams[key] = v;
}
function scheduleFlush(ms) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flushParams().catch(e => toast(viError(e), true)), ms);
}
async function flushParams() {
  clearTimeout(flushTimer);
  if (!Object.keys(pendingParams).length) return;
  const params = pendingParams;
  pendingParams = {};
  const r = await robot.call("set", { params });
  noteDirty(r);
  if (r.errors && Object.keys(r.errors).length) {
    toast("Robot không nhận: " + Object.entries(r.errors).map(([k, m]) => `${paramDef(k)?.label || k} (${m})`).join(", "), true);
    await reloadValues();
  }
}

$("#paramGroups").addEventListener("input", e => {
  const key = e.target.dataset.key;
  if (!key) return;
  const p = paramDef(key);
  if (p.type === "number" && e.target.type === "range") {
    setParamLocal(key, e.target.value, { fromRange: true });
    scheduleFlush(300);
  }
});
$("#paramGroups").addEventListener("change", e => {
  const key = e.target.dataset.key;
  if (!key) return;
  const p = paramDef(key);
  let v;
  if (p.type === "bool") v = e.target.checked;
  else if (p.type === "enum") v = e.target.value;
  else {
    if (e.target.value === "") { e.target.value = values.params[key]; return; }
    v = e.target.value;
  }
  setParamLocal(key, v);
  scheduleFlush(e.target.type === "range" ? 50 : 0);
});
$("#paramGroups").addEventListener("click", e => {
  const key = e.target.dataset?.reset;
  if (!key) return;
  const p = paramDef(key);
  setParamLocal(key, p.default);
  if (p.type === "bool") $(`#p_${key}`).checked = p.default;
  if (p.type === "enum") $(`#p_${key}`).value = p.default;
  scheduleFlush(0);
});

/* ------------------------------------------------------------- moods ---- */
function applyFacesToHero() {
  if (values?.face) oled.setFaces({ ...DEFAULT_FACES, ...values.face });
  if (values?.params?.eye_gap) oled.setGap(values.params.eye_gap);
  if (values?.params?.bright) oled.setBrightness(values.params.bright);
  renderHeroChips();
}
function moodOptions(sel) {
  return schema.moods.map(m => `<option value="${m.id}" ${m.id === sel ? "selected" : ""}>${esc(m.label)}</option>`).join("");
}
function renderMoods() {
  $("#slotList").innerHTML = schema.slots.map(s => `
    <div class="slot"><label class="name" for="slot_${s.id}">${esc(s.label)}</label>
      <select id="slot_${s.id}" data-slot="${s.id}">${moodOptions(values.map[s.id])}</select>
      <button class="btn ghost small" type="button" data-preview-slot="${s.id}" title="Xem thử trên robot" aria-label="Xem thử ${esc(s.label)} trên robot">👁</button></div>`).join("");
}
async function previewOnRobot(mood) {
  autoCycle = false;
  setHeroMood(mood);
  try { await robot.call("preview", { mood, ms: 4000 }); }
  catch (e) { toast(viError(e), true); }
}
$("#slotList").addEventListener("change", async e => {
  const slot = e.target.dataset.slot;
  if (!slot) return;
  const mood = e.target.value;
  try {
    const r = await robot.call("set", { map: { [slot]: mood } });
    values.map[slot] = mood;
    noteDirty(r);
    previewOnRobot(mood);
  } catch (ex) { toast(viError(ex), true); }
});
$("#slotList").addEventListener("click", e => {
  const b = e.target.closest("[data-preview-slot]");
  if (b) previewOnRobot(values.map[b.dataset.previewSlot]);
});

const designer = createDesigner({
  robot, heroOled: oled, heroMood: id => { autoCycle = false; setHeroMood(id); }, toast, viError, noteDirty, reloadValues,
  getSchema: () => schema,
  getValues: () => values,
  setGap(px) {
    setParamLocal("eye_gap", px);
    scheduleFlush(300);
    return values.params.eye_gap;
  },
});

/* -------------------------------------------------------------- wifi ---- */
const BRAIN_STATE = {
  off: ["Chưa có WiFi", ""], connecting: ["Đang kết nối…", "busy"],
  connected: ["Đã kết nối", "ok"], failed: ["Không kết nối được", "bad"],
};
const NODE_STATE = {
  idle: ["Chưa gửi", ""], sending: ["Đang gửi…", "busy"], rebooting: ["Đang khởi động lại…", "busy"],
  connected: ["Đã có WiFi", "ok"], failed: ["Lỗi", "bad"],
};
let lastWifi = null, lastNode = null;

function pill([text, cls]) { return `<span class="pill ${cls}">${esc(text)}</span>`; }
function renderNet(w, n) {
  if (w) {
    lastWifi = w;
    $("#netBrain").innerHTML = `<h3>Bộ não ${pill(BRAIN_STATE[w.state] || [w.state, ""])}</h3><dl>
      <dt>Mạng</dt><dd>${esc(w.ssid || "—")}</dd>
      ${w.ip ? `<dt>Địa chỉ</dt><dd>${esc(w.ip)}</dd>` : ""}
      ${w.rssi ? `<dt>Tín hiệu</dt><dd>${w.rssi} dBm</dd>` : ""}
      <dt>Tên trong mạng</dt><dd>${esc(w.hostname || "—")}</dd></dl>`;
  }
  if (n) {
    lastNode = n;
    $("#netNode").innerHTML = `<h3>Node RuView ${pill(NODE_STATE[n.state] || [n.state, ""])}</h3><dl>
      <dt>Dây nối</dt><dd>${n.wired ? "Có" : "Chưa nối (cần dây sang GPIO16 của node)"}</dd>
      ${n.ssid ? `<dt>Mạng</dt><dd>${esc(n.ssid)}</dd>` : ""}
      <dt>Dữ liệu cảm biến</dt><dd>${n.online ? "Đang nhận" : "Không có"}</dd>
      ${n.fw ? `<dt>Firmware node</dt><dd>${esc(n.fw)}</dd>` : ""}
      ${n.error ? `<dt>Lỗi</dt><dd>${esc(viError(n.error))}</dd>` : ""}</dl>`;
    // No wire: the node cannot be reached, only the brain.
    $$('#wifiTarget input[value="both"], #wifiTarget input[value="node"]').forEach(i => (i.disabled = !n.wired));
    if (!n.wired) $('#wifiTarget input[value="brain"]').checked = true;
  }
  renderOtaHint();
}
async function refreshWifi() {
  const r = await robot.call("wifi.status");
  renderNet(r.wifi, r.node);
  return r;
}

const bars = rssi => {
  const n = rssi >= -55 ? 4 : rssi >= -65 ? 3 : rssi >= -75 ? 2 : 1;
  return `<span class="bars" aria-label="Sóng ${n}/4">${[4, 7, 10, 12].map((h, i) => `<i class="${i < n ? "on" : ""}" style="height:${h}px"></i>`).join("")}</span>`;
};
$("#btnScan").addEventListener("click", async () => {
  const btn = $("#btnScan"), list = $("#netList");
  btn.disabled = true;
  btn.textContent = "Đang quét…";
  list.innerHTML = `<li class="muted">Robot đang tìm mạng WiFi, mất vài giây…</li>`;
  try {
    const r = await robot.call("wifi.scan", {}, 15000);
    const nets = r.networks || [];
    list.innerHTML = nets.length
      ? nets.map(n => `<li><button type="button" data-ssid="${esc(n.ssid)}" data-secure="${n.secure}" aria-pressed="false">
          <span>${n.secure ? "🔒" : "🔓"} ${esc(n.ssid)}</span><span class="meta">${n.rssi} dBm${bars(n.rssi)}</span></button></li>`).join("")
      : `<li class="muted">Không thấy mạng nào. Robot chỉ thấy mạng 2,4 GHz.</li>`;
  } catch (e) {
    list.innerHTML = `<li class="muted">${esc(viError(e))}</li>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Quét lại";
  }
});
$("#netList").addEventListener("click", e => {
  const b = e.target.closest("[data-ssid]");
  if (!b) return;
  $$("#netList [data-ssid]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  $("#wifiSsid").value = b.dataset.ssid;
  if (b.dataset.secure === "false") $("#wifiPass").value = "";
  $("#wifiPass").focus();
});
$("#btnShowPass").addEventListener("click", e => {
  const pw = $("#wifiPass"), on = pw.type === "password";
  pw.type = on ? "text" : "password";
  e.target.textContent = on ? "Ẩn" : "Hiện";
  e.target.setAttribute("aria-pressed", String(on));
});

$("#wifiForm").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("#wifiErr");
  const ssid = $("#wifiSsid").value;
  const pass = $("#wifiPass").value;
  const target = $('#wifiTarget input[name="target"]:checked').value;
  const toNode = target !== "brain";
  const fail = msg => { err.textContent = msg; err.hidden = false; };
  err.hidden = true;
  if (!ssid || utf8len(ssid) > 32) return fail("Tên mạng phải dài 1–32 byte.");
  if (utf8len(pass) > 63) return fail("Mật khẩu dài tối đa 63 byte.");
  if (toNode && pass.length < 8) return fail("Node RuView cần mạng có mật khẩu từ 8 ký tự. Mạng không mật khẩu thì chọn \"Chỉ bộ não\".");
  if (!toNode && pass && pass.length < 8) return fail("Mật khẩu WiFi (WPA) dài ít nhất 8 ký tự.");

  const btn = $("#btnWifi");
  btn.disabled = true;
  btn.textContent = "Đang gửi…";
  try {
    const args = { ssid, target };
    if (pass) args.pass_enc = await robot.encrypt(pass);
    const r = await robot.call("wifi.set", args, 8000);
    $("#wifiPass").value = "";
    renderNet(r.wifi, r.node);
    toast("Đã gửi WiFi. Đang chờ robot kết nối…");
    await watchWifi(target);
  } catch (ex) {
    fail(viError(ex));
  } finally {
    btn.disabled = false;
    btn.textContent = "Gửi WiFi cho robot";
  }
});

// Polls until the brain and/or the node settle, at most ~2 minutes.
async function watchWifi(target) {
  const wantBrain = target !== "node", wantNode = target !== "brain";
  for (let i = 0; i < 80 && robot.connected; i++) {
    await sleep(1500);
    let r;
    try { r = await refreshWifi(); } catch { continue; }
    const brainDone = !wantBrain || ["connected", "failed", "off"].includes(r.wifi.state);
    const nodeDone = !wantNode || ["connected", "failed", "idle"].includes(r.node.state);
    if (brainDone && nodeDone) {
      const parts = [];
      if (wantBrain) parts.push(r.wifi.state === "connected" ? `bộ não đã vào mạng (${r.wifi.ip})` : "bộ não không kết nối được");
      if (wantNode) parts.push(r.node.state === "connected" ? "node đã có WiFi" : "node lỗi: " + viError(r.node.error || ""));
      const ok = (!wantBrain || r.wifi.state === "connected") && (!wantNode || r.node.state === "connected");
      const msg = parts.join(", ");
      toast(msg.charAt(0).toUpperCase() + msg.slice(1) + ".", !ok);
      return;
    }
  }
}

$("#btnForget").addEventListener("click", async () => {
  if (!confirm("Xoá WiFi đã lưu trong bộ não? Robot sẽ tắt WiFi cho tới khi được cấp lại. Node không bị ảnh hưởng.")) return;
  try {
    const r = await robot.call("wifi.forget");
    renderNet(r.wifi, null);
    toast("Bộ não đã quên WiFi.");
  } catch (e) { toast(viError(e), true); }
});

/* ------------------------------------------------------------ status ---- */
const STATE_VI = {
  IDLE: "Không có ai", NOTICED: "Thấy người ở xa", GREETING: "Đang chào", ENGAGED: "Có người ở gần",
  GOODBYE: "Đang tạm biệt", SENSOR_LOST: "Mất cảm biến",
};
const ZONE_VI = { none: "Không có", far: "Xa", mid: "Vừa", near: "Gần" };
const yes = (b, y = "Có", n = "Không") => [b ? y : n, b ? "ok" : ""];
function uptime(s) {
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h ? `${h} giờ ${m} phút` : m ? `${m} phút ${s % 60} giây` : `${s} giây`;
}
function renderStatus(st) {
  const radarSrc = { rd03: "Rd-03", node: "qua node", none: "không có" }[st.radar_src] || st.radar_src;
  const items = [
    ["Tình huống", [STATE_VI[st.state] || st.state, ""]],
    ["Biểu cảm", [moodLabels[st.mood] || st.mood, ""]],
    ["Có người", yes(st.present)],
    ["Vùng", [ZONE_VI[st.zone] || st.zone, ""]],
    ["Khoảng cách", [st.distance_cm > 0 ? st.distance_cm + " cm" : "—", ""]],
    ["CSI (WiFi)", yes(st.csi, "Thấy người", "Không")],
    ["Radar", yes(st.radar, "Thấy người", "Không")],
    ["Nguồn radar", [radarSrc, ""]],
    ["Node RuView", st.node_ok ? ["Đang gửi dữ liệu", "ok"] : ["Im lặng", "bad"]],
    ["Rd-03", st.rd03_ok ? ["Có tín hiệu", "ok"] : ["Không có", ""]],
    ["Cử động", [Number(st.motion ?? 0).toFixed(1), ""]],
    ["Màn hình", st.oled_ok ? ["Ổn", "ok"] : ["Lỗi", "bad"]],
    ["Âm thanh", st.audio_ok ? ["Ổn", "ok"] : ["Lỗi", "bad"]],
    ["WiFi bộ não", [(BRAIN_STATE[st.wifi] || [st.wifi])[0], st.wifi === "connected" ? "ok" : ""]],
    ["WiFi node", [(NODE_STATE[st.node_wifi] || [st.node_wifi])[0], st.node_wifi === "connected" ? "ok" : ""]],
    ["Đã chạy", [uptime(st.uptime_s || 0), ""]],
    ["RAM trống", [Math.round((st.free_heap || 0) / 1024) + " KB", ""]],
  ];
  $("#statGrid").innerHTML = items.map(([k, [v, cls]]) =>
    `<div class="stat"><div class="k">${esc(k)}</div><div class="v ${cls}">${esc(v)}</div></div>`).join("");
}

let pollTimer = 0, pollTick = 0, polling = false;
async function pollStatus() {
  if (polling || !robot.connected || !robot.paired) return;
  polling = true;
  try {
    const r = await robot.call("status");
    const st = r.status || {};
    noteDirty(r);
    if (activeTab === "status") renderStatus(st);
    if (st.mood && oled.faces[st.mood]) {
      autoCycle = false;
      if (st.mood !== oled.mood) setHeroMood(st.mood);
    }
  } catch { /* the next tick retries; a dropped link fires "disconnected" */ }
  polling = false;
}
function startPolling() {
  stopPolling();
  $("#deviceNote").textContent = "Đang hiện đúng biểu cảm của " + robot.name + ".";
  pollTimer = setInterval(() => {
    if (document.hidden) return;
    pollTick++;
    if (activeTab === "status" || pollTick % 3 === 0) pollStatus();
  }, 1000);
}
function stopPolling() {
  clearInterval(pollTimer);
  clearInterval(otaTimer);
  autoCycle = true;
  $("#deviceNote").textContent = "Mô phỏng. Khi đã kết nối, màn này hiện đúng biểu cảm robot đang hiện.";
}

/* --------------------------------------------------------------- ota ---- */
const vparts = v => String(v || "0").split(".").map(n => parseInt(n, 10) || 0);
function newer(a, b) {
  const x = vparts(a), y = vparts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}
let otaTimer = 0, otaRunning = false;

function renderOta() {
  if (!robot.info || otaRunning) return;
  const card = $("#otaCard");
  const board = robot.info.board, cur = robot.info.fw;
  const b = manifest?.boards?.[board];
  const versions = b?.versions || [];
  const latest = versions.find(v => v.version === b?.latest) || versions[0];
  const upToDate = latest && !newer(latest.version, cur);
  let html = `<h3>Cập nhật firmware</h3><dl class="ota-rows">
    <dt>Board</dt><dd>${esc(boardLabel(board))}</dd>
    <dt>Đang chạy</dt><dd>${esc(cur)}</dd>
    <dt>Bản mới nhất</dt><dd>${latest ? esc(latest.version) + (latest.notes ? " · " + esc(latest.notes) : "") : "Chưa có bản phát hành cho board này"}</dd></dl>`;
  if (latest) {
    html += upToDate
      ? `<p class="muted">Robot đang chạy bản mới nhất.</p>`
      : `<button class="btn primary" type="button" data-ota="${esc(latest.version)}">Cập nhật lên ${esc(latest.version)}</button>`;
    if (versions.length && advBox.checked) {
      html += `<div class="field adv-only" style="margin-top:16px"><span class="lbl">Cài một bản bất kỳ (kể cả bản cũ hơn)</span>
        <div class="row"><select id="otaPick" style="max-width:260px">${versions.map(v => `<option value="${esc(v.version)}">${esc(v.version)}${v.date ? " · " + esc(v.date) : ""}</option>`).join("")}</select>
        <button class="btn ghost small" type="button" id="btnOtaPick">Cài bản này</button></div></div>`;
    }
  }
  html += `<p class="muted" id="otaHint" style="margin-top:14px"></p><p class="err" id="otaErr" hidden></p>`;
  card.innerHTML = html;
  renderOtaHint();
}
function renderOtaHint() {
  const h = $("#otaHint");
  if (!h) return;
  const online = lastWifi?.state === "connected";
  h.textContent = online
    ? "Robot tải firmware qua WiFi, kiểm tra SHA-256 rồi tự khởi động lại. Trong lúc tải, mắt vẫn chạy và màn hình hiện thanh tiến độ."
    : "Cần cấp WiFi cho bộ não trước (thẻ WiFi): robot tự tải firmware qua mạng.";
  $$("#otaCard [data-ota], #btnOtaPick").forEach(b => (b.disabled = !online));
}

async function startOta(version) {
  const b = manifest.boards[robot.info.board];
  const v = b.versions.find(x => x.version === version);
  if (!v) return;
  if (!confirm(`Cập nhật ${robot.name} lên firmware ${version}? Robot sẽ tự khởi động lại khi xong, sau đó cần kết nối lại.`)) return;
  const url = new URL(v.file, location.href).href;
  const err = $("#otaErr");
  err.hidden = true;
  try {
    await robot.call("ota.start", { url, sha256: v.sha256 }, 8000);
  } catch (e) {
    err.textContent = viError(e);
    err.hidden = false;
    return;
  }
  otaRunning = true;
  $("#otaCard").innerHTML = `<h3>Đang cập nhật lên ${esc(version)}</h3>
    <div class="progress"><i id="otaBar"></i></div><p class="muted" id="otaText">Đang tải…</p>`;
  lostReason = `Robot đang khởi động lại với firmware ${version}. Đợi khoảng 15 giây rồi bấm "Kết nối lại" và nhập mã mới trên màn robot.`;
  clearInterval(otaTimer);
  otaTimer = setInterval(async () => {
    try {
      const { ota } = await robot.call("ota.status");
      const p = Math.max(0, ota.progress);
      $("#otaBar").style.width = p + "%";
      $("#otaText").textContent = ota.state === "downloading" ? `Đang tải… ${ota.progress >= 0 ? p + "%" : ""}`
        : ota.state === "done" ? "Xong. Robot đang khởi động lại…" : ota.state === "failed" ? "Lỗi: " + viError(ota.error || "") : ota.state;
      if (ota.state === "failed") {
        clearInterval(otaTimer);
        otaRunning = false;
        lostReason = "";
        toast("Cập nhật lỗi: " + viError(ota.error || "") + ". Robot vẫn chạy bản cũ.", true);
        setTimeout(renderOta, 4000);
      }
    } catch { /* robot restarting: the disconnect handler takes over */ }
  }, 1000);
}
$("#otaCard").addEventListener("click", e => {
  const b = e.target.closest("[data-ota]");
  if (b) startOta(b.dataset.ota);
  if (e.target.id === "btnOtaPick") startOta($("#otaPick").value);
});
robot.addEventListener("disconnected", () => { otaRunning = false; });

/* -------------------------------------------------------------- node ---- */
// RuView node settings and firmware, through the brain (node.* commands).
const NODE_BOARD = "node-esp32s3";
let nodeCfg = null;          // last values: fw, patch, ip, ota, params
let nodeEdit = {};           // local changes not sent yet
let nodeLoading = false, nodeErr = "", nodeBusy = "", nodeOtaRunning = false;
const nodeDefs = () => schema?.node_params || [];
const nodeDef = key => nodeDefs().find(p => p.key === key);
const nodeVersion = c => (c?.fw ? `${c.fw}+r${c.patch || 0}` : "");
function nodeNewer(a, b) {
  const [av, ar] = String(a || "").split("+r"), [bv, br] = String(b || "").split("+r");
  if (newer(av, bv)) return true;
  if (newer(bv, av)) return false;
  return (parseInt(ar, 10) || 0) > (parseInt(br, 10) || 0);
}

function maybeReadNode() {
  if (!nodeCfg && !nodeLoading && !nodeErr && nodeDefs().length) readNode();
}
async function readNode() {
  if (nodeLoading || !nodeDefs().length) return;
  nodeLoading = true;
  nodeErr = "";
  renderNode(); renderNodeOta();
  try {
    const r = await robot.call("node.get", {}, 8000);
    nodeCfg = r.node?.node || null;
    nodeEdit = {};
  } catch (e) {
    nodeErr = viError(e);
  }
  nodeLoading = false;
  renderNode(); renderNodeOta();
}

// Polls node.status until the node is done (or failed). onTick sees each reply.
async function waitNode(onTick, limitMs) {
  const end = Date.now() + limitMs;
  while (Date.now() < end && robot.connected) {
    await sleep(1000);
    let st;
    try { st = (await robot.call("node.status")).node; } catch { continue; }
    onTick?.(st);
    if (st.state === "done" || st.state === "failed" || st.state === "idle") return st;
  }
  return { state: "failed", error: "node not back after the change" };
}

function nodeValue(key) {
  return key in nodeEdit ? nodeEdit[key] : nodeCfg?.params?.[key];
}
function nodeChanged() {
  return Object.keys(nodeEdit).filter(k => nodeEdit[k] !== nodeCfg?.params?.[k]);
}

function renderNode() {
  const card = $("#nodeCard");
  if (!card || !schema) return;
  card.hidden = !nodeDefs().length;   // brain firmware older than 0.9
  if (card.hidden) return;
  let html = `<h3>Node RuView <span class="badge-adv">Nâng cao</span></h3>
    <p class="muted">Thông số xử lý sóng WiFi trên node. Bấm <b>Áp dụng cho node</b>: node tự lưu rồi khởi động lại (khoảng 5 giây, robot tạm mất dữ liệu cảm biến). Không cần bấm Lưu vào robot.</p>`;
  if (nodeBusy) {
    html += `<p class="node-busy"><span class="spin-s" aria-hidden="true"></span>${esc(nodeBusy)}</p>`;
  } else if (!nodeCfg) {
    html += nodeLoading
      ? `<p class="node-busy"><span class="spin-s" aria-hidden="true"></span>Đang đọc thông số từ node…</p>`
      : `<p class="err">${esc(nodeErr || "Chưa đọc thông số node.")}</p>
         <div class="row"><button class="btn ghost small" type="button" data-node-read>Đọc lại</button></div>`;
  } else {
    const c = nodeCfg;
    html += `<p class="node-meta">Firmware ${esc(nodeVersion(c))}${c.ip ? " · IP " + esc(c.ip) : " · chưa có WiFi"}</p>`;
    for (const p of nodeDefs()) {
      const v = nodeValue(p.key) ?? p.default;
      const changed = v !== p.default;
      html += `<div class="param${changed ? " changed" : ""}${p.key in nodeEdit && nodeEdit[p.key] !== c.params?.[p.key] ? " edited" : ""}" data-nparam="${p.key}">
        <div><label class="name" for="n_${p.key}">${esc(p.label)}</label>
          ${p.help ? `<div class="help">${esc(p.help)}</div>` : ""}
          <div class="def">Mặc định: ${esc(fmt(p, p.default))}${changed ? ` · <button type="button" data-nreset="${p.key}">Đặt lại</button>` : ""}</div></div>
        <div class="ctl">${paramControl(p, v, "n_")}</div></div>`;
    }
    const n = nodeChanged().length;
    html += `<div class="row node-actions">
      <button class="btn primary small" type="button" id="btnNodeApply" ${n ? "" : "disabled"}>Áp dụng cho node${n ? ` (${n})` : ""}</button>
      <button class="btn ghost small" type="button" id="btnNodeDiscard" ${n ? "" : "disabled"}>Bỏ thay đổi</button>
      <button class="btn ghost small" type="button" data-node-read>Đọc lại</button>
      <button class="btn ghost small" type="button" id="btnNodeDefaults">Đưa node về mặc định</button></div>`;
  }
  card.innerHTML = html;
}

function setNodeLocal(key, v, { fromRange = false } = {}) {
  const p = nodeDef(key);
  if (p.type === "number") v = clampParam(p, v);
  nodeEdit[key] = v;
  const row = $(`[data-nparam="${key}"]`);
  if (row && p.type === "number")
    row.querySelectorAll("input").forEach(i => { if (!(fromRange && i.type === "range")) i.value = v; });
  if (row) {
    const changed = v !== p.default;
    row.classList.toggle("changed", changed);
    row.classList.toggle("edited", v !== nodeCfg?.params?.[key]);
    row.querySelector(".def").innerHTML = `Mặc định: ${esc(fmt(p, p.default))}${changed ? ` · <button type="button" data-nreset="${key}">Đặt lại</button>` : ""}`;
  }
  const n = nodeChanged().length;
  const a = $("#btnNodeApply");
  if (a) { a.disabled = !n; a.textContent = "Áp dụng cho node" + (n ? ` (${n})` : ""); }
  const d = $("#btnNodeDiscard");
  if (d) d.disabled = !n;
}

async function applyNode(params, doneMsg) {
  try {
    await robot.call("node.set", { params }, 6000);
  } catch (e) {
    const errs = e.reply?.errors;
    toast(errs && Object.keys(errs).length
      ? "Node không nhận: " + Object.keys(errs).map(k => nodeDef(k)?.label || k).join(", ")
      : viError(e), true);
    return;
  }
  nodeBusy = "Node đang lưu và khởi động lại…";
  renderNode();
  const st = await waitNode(null, 40000);
  nodeBusy = "";
  if (st.state === "done") {
    if (st.node) nodeCfg = st.node;
    nodeEdit = {};
    toast(doneMsg);
    renderNode(); renderNodeOta();
  } else {
    toast(viError(st.error || "node not back after the change"), true);
    nodeCfg = null;
    readNode();
  }
}

$("#nodeCard").addEventListener("input", e => {
  const key = e.target.dataset.key;
  if (key && e.target.type === "range") setNodeLocal(key, e.target.value, { fromRange: true });
});
$("#nodeCard").addEventListener("change", e => {
  const key = e.target.dataset.key;
  if (!key) return;
  const p = nodeDef(key);
  if (p.type === "enum") return setNodeLocal(key, e.target.value);
  if (e.target.value === "") { e.target.value = nodeValue(key); return; }
  setNodeLocal(key, e.target.value);
});
$("#nodeCard").addEventListener("click", e => {
  const t = e.target;
  if (t.closest("[data-node-read]")) { nodeCfg = null; readNode(); return; }
  if (t.dataset?.nreset) {
    const p = nodeDef(t.dataset.nreset);
    setNodeLocal(p.key, p.default);
    if (p.type === "enum") $(`#n_${p.key}`).value = p.default;
    return;
  }
  if (t.id === "btnNodeDiscard") { nodeEdit = {}; renderNode(); return; }
  if (t.id === "btnNodeApply") {
    const params = Object.fromEntries(nodeChanged().map(k => [k, nodeEdit[k]]));
    if (Object.keys(params).length) applyNode(params, "Node đã nhận thông số mới.");
    return;
  }
  if (t.id === "btnNodeDefaults") {
    if (!confirm("Đưa mọi thông số của node về mặc định? Node sẽ khởi động lại.")) return;
    applyNode(Object.fromEntries(nodeDefs().map(p => [p.key, null])), "Node đã về thông số mặc định.");
  }
});

function renderNodeOta() {
  const card = $("#nodeOtaCard");
  if (!card || !robot.info || nodeOtaRunning) return;
  card.hidden = !nodeDefs().length;
  if (card.hidden) return;
  const b = manifest?.boards?.[NODE_BOARD];
  const versions = b?.versions || [];
  const latest = versions.find(v => v.version === b?.latest) || versions[0];
  const cur = nodeVersion(nodeCfg);
  let html = `<h3>Firmware node RuView</h3><dl class="ota-rows">
    <dt>Đang chạy</dt><dd>${cur ? esc(cur) : nodeLoading ? "Đang đọc…" : "Chưa biết"}</dd>
    <dt>Bản mới nhất</dt><dd>${latest ? esc(latest.version) + (latest.notes ? " · " + esc(latest.notes) : "") : "Chưa có bản phát hành cho node"}</dd></dl>`;
  if (!cur) {
    if (nodeErr) html += `<p class="err">${esc(nodeErr)}</p>`;
    if (!nodeLoading) html += `<button class="btn ghost small" type="button" data-node-read>Đọc phiên bản node</button>`;
  } else if (latest) {
    html += nodeNewer(latest.version, cur)
      ? `<button class="btn primary" type="button" data-node-ota="${esc(latest.version)}">Cập nhật node lên ${esc(latest.version)}</button>`
      : `<p class="muted">Node đang chạy bản mới nhất.</p>`;
    if (advBox.checked && versions.length) {
      html += `<div class="field adv-only" style="margin-top:16px"><span class="lbl">Cài một bản bất kỳ cho node</span>
        <div class="row"><select id="nodeOtaPick" style="max-width:260px">${versions.map(v => `<option value="${esc(v.version)}">${esc(v.version)}${v.date ? " · " + esc(v.date) : ""}</option>`).join("")}</select>
        <button class="btn ghost small" type="button" id="btnNodeOtaPick">Cài bản này</button></div></div>`;
    }
  }
  let hint = "Node tự tải firmware qua WiFi của nó, kiểm tra SHA-256 rồi khởi động lại. Trong lúc đó robot tạm không nhận dữ liệu cảm biến; mắt vẫn chạy.";
  let can = true;
  if (cur && !nodeCfg.ip) { hint = "Node chưa có WiFi: cấp WiFi cho node ở thẻ WiFi trước."; can = false; }
  else if (cur && nodeCfg.ota === false) { hint = "Node chưa có phân vùng OTA: nạp node qua cáp USB một lần."; can = false; }
  html += `<p class="muted" style="margin-top:14px">${esc(hint)}</p><p class="err" id="nodeOtaErr" hidden></p>`;
  card.innerHTML = html;
  $$("#nodeOtaCard [data-node-ota], #btnNodeOtaPick").forEach(x => (x.disabled = !can));
}

async function startNodeOta(version) {
  const v = manifest?.boards?.[NODE_BOARD]?.versions?.find(x => x.version === version);
  if (!v) return;
  if (!confirm(`Cập nhật node RuView lên ${version}? Node tự tải qua WiFi rồi khởi động lại; bộ não vẫn giữ kết nối với trang.`)) return;
  const err = $("#nodeOtaErr");
  try {
    await robot.call("node.ota", { url: new URL(v.file, location.href).href, sha256: v.sha256 }, 6000);
  } catch (e) {
    err.textContent = viError(e);
    err.hidden = false;
    return;
  }
  nodeOtaRunning = true;
  const card = $("#nodeOtaCard");
  card.innerHTML = `<h3>Đang cập nhật node lên ${esc(version)}</h3>
    <div class="progress"><i id="nodeOtaBar"></i></div><p class="muted" id="nodeOtaText">Node đang tải…</p>`;
  const st = await waitNode(s => {
    const p = Math.max(0, s.progress ?? 0);
    $("#nodeOtaBar").style.width = (s.state === "rebooting" ? 100 : p) + "%";
    $("#nodeOtaText").textContent = s.state === "updating" ? `Node đang tải… ${s.progress >= 0 ? p + "%" : ""}`
      : s.state === "rebooting" ? "Đã kiểm tra SHA-256. Node đang khởi động bản mới…" : s.state;
  }, 6 * 60000);
  nodeOtaRunning = false;
  if (st.state === "done") {
    if (st.node) nodeCfg = st.node;
    toast(`Node đã chạy firmware ${nodeVersion(nodeCfg)}.`);
  } else {
    toast("Cập nhật node lỗi: " + viError(st.error || "") , true);
  }
  renderNodeOta(); renderNode();
}
$("#nodeOtaCard").addEventListener("click", e => {
  if (e.target.closest("[data-node-read]")) { nodeErr = ""; readNode(); return; }
  const b = e.target.closest("[data-node-ota]");
  if (b) startNodeOta(b.dataset.nodeOta);
  if (e.target.id === "btnNodeOtaPick") startNodeOta($("#nodeOtaPick").value);
});
robot.addEventListener("disconnected", () => { nodeOtaRunning = false; nodeLoading = false; nodeBusy = ""; });

/* --------------------------------------------------------- USB flash ---- */
// ESP Web Tools (vendored, Apache-2.0) flashes over Web Serial. The publish
// script writes one ESP Web Tools manifest per board (boards[x].webflash).
const USB_TARGETS = [
  ["esp32", "Bộ não ESP32 (WROOM DevKit)", "Nạp lần đầu, hoặc khi cập nhật qua WiFi không được."],
  ["esp32s3", "Bộ não ESP32-S3 Super Mini", "Nạp lần đầu, hoặc khi cập nhật qua WiFi không được."],
  [NODE_BOARD, "Node RuView (ESP32-S3)", "RuView kèm các bản vá cho robot. Cần nạp một lần để trang chỉnh được node."],
];
let ewtLoaded = false;
function renderUsb() {
  const host = $("#usbList");
  if (!host) return;
  const serial = "serial" in navigator;
  const chk = $("#usbCheck");
  chk.className = "check " + (serial ? "ok" : "no");
  chk.innerHTML = `<span class="dot"></span><span>${serial ? "Trình duyệt này nạp được qua USB."
    : "Trình duyệt này không có Web Serial. Dùng Chrome hoặc Edge trên máy tính (Android chưa nạp được)."}</span>`;
  const cards = USB_TARGETS.map(([board, label, note]) => {
    const b = manifest?.boards?.[board];
    const ver = b?.webflash_version || b?.latest;
    const ok = b?.webflash && ver;
    const btn = ok && serial
      ? `<esp-web-install-button manifest="firmware/${esc(b.webflash)}"><button slot="activate" class="btn primary small" type="button">Nạp ${esc(ver)} qua USB</button>
           <span slot="unsupported" class="muted">Trình duyệt không hỗ trợ.</span><span slot="not-allowed" class="muted">Trang cần chạy qua https.</span></esp-web-install-button>`
      : `<span class="muted">${ok ? "Cần Chrome/Edge trên máy tính." : "Chưa có bản phát hành."}</span>`;
    return `<div class="card usb"><h3>${esc(label)}</h3><p>${esc(note)}</p><div class="usb-act">${btn}</div></div>`;
  });
  host.innerHTML = cards.join("");
  if (serial && !ewtLoaded && USB_TARGETS.some(([b]) => manifest?.boards?.[b]?.webflash)) {
    ewtLoaded = true;
    import("../vendor/esp-web-tools/install-button.js").catch(() => { ewtLoaded = false; });
  }
}

/* ---------------------------------------------------------- releases ---- */
async function loadManifest() {
  const el = $("#fw");
  try {
    const res = await fetch("firmware/manifest.json", { cache: "no-store" });
    manifest = await res.json();
    const rows = [];
    for (const [board, b] of Object.entries(manifest.boards || {}))
      for (const v of b.versions || [])
        rows.push(`<tr><td>${esc(b.label || board)}</td><td>${esc(v.version)}${v.version === b.latest ? " · mới nhất" : ""}</td><td>${esc(v.date)}</td><td>${esc(v.notes)}</td><td class="mono">${esc(v.sha256)}</td></tr>`);
    const latest = Object.values(manifest.boards || {}).map(b => b.latest).filter(Boolean)[0];
    if (latest) $("#ver").textContent = "firmware " + latest;
    el.innerHTML = rows.length
      ? `<div style="overflow-x:auto"><table><thead><tr><th>Board</th><th>Phiên bản</th><th>Ngày</th><th>Thay đổi</th><th>SHA-256</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`
      : `<p class="empty">Chưa có bản phát hành. Bản đầu tiên đang được thử trên mạch; trong lúc chờ, nạp firmware qua USB từ mã nguồn.</p>`;
  } catch {
    el.innerHTML = `<p class="empty">Không đọc được danh sách firmware.</p>`;
  }
  renderUsb();
  if (robot.info) { renderOta(); renderNodeOta(); }
}

/* -------------------------------------------------------------- start ---- */
window.addEventListener("beforeunload", e => {
  if (dirty && robot.connected) { e.preventDefault(); e.returnValue = ""; }
});
initSupport();
loadManifest();
