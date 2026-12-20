// Face sets: ready-made looks for all six moods, user sets kept in the
// browser, and the JSON file format used to export/import them.
// Every shape stays inside the firmware limits (schema.face.fields:
// w 4-64, h 2-60, r 0-30, dy -20..20). Gap + eye width stays near 92 px,
// like the default set, so a lively glance (up to 20 px) is not cut off.
// Faces may also have a pupil, a mouth and an effect (fx); firmware older
// than 0.10.0 has none of these, and normalizeFaces drops them for it.
// A face with a mouth keeps its eyes' lower edge (32 + dy + h/2) at or
// above y 46, so a glance down does not run the eyes into the mouth.

import { DEFAULT_FACES } from "./oled.js";

export const FILE_KIND = "robot-ruview-faces";
const STORE = "robot.facesets";

const e = (w, h, r, dy = 0) => ({ w, h, r, dy });
// Same eye on both sides unless a right eye is given.
function face(left, opts = {}, right = left) {
  return { left, right, lid: "none", overlay: "none", gaze: "lively", blink: "normal",
    pupil: "none", mouth: "none", fx: "none", ...opts };
}

export const PRESETS = [
  {
    id: "default", name: "Mặc định", desc: "Bộ mắt robot dùng khi xuất xưởng.", gap: 52,
    faces: DEFAULT_FACES,
  },
  {
    id: "round", name: "Tròn", desc: "Mắt tròn, bo hết cỡ, trông dễ thương.", gap: 52,
    faces: {
      sleepy:  face(e(42, 10, 4, 8), { gaze: "calm", blink: "slow" }),
      normal:  face(e(40, 40, 18)),
      curious: face(e(36, 36, 16), {}, e(44, 44, 20, -2)),
      happy:   face(e(42, 36, 16), { lid: "happy" }),
      sad:     face(e(38, 34, 15, 4), { lid: "sad" }),
      lost:    face(e(22, 22, 10, 6), { overlay: "question", gaze: "calm" }),
    },
  },
  {
    id: "block", name: "Vuông máy", desc: "Góc vuông, nét điện tử kiểu robot cổ điển.", gap: 52,
    faces: {
      sleepy:  face(e(40, 6, 1, 10), { gaze: "calm", blink: "slow" }),
      normal:  face(e(40, 30, 2)),
      curious: face(e(34, 28, 2), {}, e(42, 34, 2, -2)),
      happy:   face(e(42, 28, 2), { lid: "happy" }),
      sad:     face(e(40, 26, 2, 4), { lid: "sad" }),
      lost:    face(e(22, 22, 2, 6), { overlay: "question", gaze: "calm" }),
    },
  },
  {
    id: "narrow", name: "Mắt hẹp", desc: "Mắt dài và hẹp, trông lạnh lùng, ngầu.", gap: 52,
    faces: {
      sleepy:  face(e(40, 6, 2, 8), { gaze: "calm", blink: "slow" }),
      normal:  face(e(40, 16, 6), { gaze: "calm" }),
      curious: face(e(36, 16, 6), {}, e(42, 22, 7, -2)),
      happy:   face(e(42, 20, 8), { lid: "happy" }),
      sad:     face(e(38, 14, 5, 4), { lid: "sad", gaze: "calm" }),
      lost:    face(e(22, 12, 4, 6), { overlay: "question", gaze: "calm" }),
    },
  },
  {
    id: "small", name: "Nhỏ hiền", desc: "Mắt nhỏ, đặt gần nhau, chớp chậm.", gap: 44,
    faces: {
      sleepy:  face(e(24, 6, 2, 6), { gaze: "calm", blink: "slow" }),
      normal:  face(e(22, 26, 9), { gaze: "calm", blink: "slow" }),
      curious: face(e(20, 24, 9), {}, e(26, 30, 11, -2)),
      happy:   face(e(26, 22, 9), { lid: "happy" }),
      sad:     face(e(22, 20, 8, 4), { lid: "sad", gaze: "calm", blink: "slow" }),
      lost:    face(e(14, 14, 5, 6), { overlay: "question", gaze: "calm" }),
    },
  },
  {
    id: "kitten", name: "Mèo con", desc: "Mắt mèo con ngươi dọc, miệng ω, có tim, nước mắt và Zzz. Cần firmware 0.10.0.", gap: 54,
    faces: {
      sleepy:  face(e(36, 8, 4, 6), { gaze: "calm", blink: "slow", mouth: "cat", fx: "zzz" }),
      normal:  face(e(26, 28, 12, -2), { pupil: "slit", mouth: "cat" }),
      curious: face(e(24, 26, 11, -2), { pupil: "round", mouth: "o" }, e(30, 32, 14, -4)),
      happy:   face(e(30, 24, 12, -2), { lid: "happy", blink: "wink", mouth: "smile", fx: "heart" }),
      sad:     face(e(26, 24, 10, 0), { lid: "sad", pupil: "dot", mouth: "frown", fx: "tear" }),
      lost:    face(e(18, 18, 8, 4), { overlay: "question", gaze: "calm", pupil: "dot", mouth: "wave" }),
    },
  },
];

/* --------------------------------------------------------- validation ---- */
// Limits and allowed values from the robot's schema. Without a robot (no
// schema yet) the values of the current firmware are used; with one, only
// what it lists, so a face never carries a value an older robot rejects.
const ALL_OPTIONS = {
  lid: ["none", "happy", "sad"],
  overlay: ["none", "question"],
  gaze: ["lively", "calm"],
  blink: ["normal", "slow", "wink"],
  pupil: ["none", "round", "slit", "dot"],
  mouth: ["none", "cat", "smile", "open", "frown", "o", "wave"],
  fx: ["none", "zzz", "heart", "tear", "bang", "sparkle"],
};
function limits(schema) {
  const fields = schema?.face?.fields || [
    { key: "w", min: 4, max: 64 }, { key: "h", min: 2, max: 60 }, { key: "r", min: 0, max: 30 }, { key: "dy", min: -20, max: 20 }];
  const pick = k => schema?.face ? (schema.face[k] || []).map(o => o.value) : ALL_OPTIONS[k];
  return {
    fields,
    options: Object.fromEntries(Object.keys(ALL_OPTIONS).map(k => [k, pick(k)])),
    moods: (schema?.moods || []).map(m => m.id).concat(schema?.moods ? [] : Object.keys(DEFAULT_FACES)),
  };
}

// Cleans faces from a file or a preset: integers clamped to the limits,
// known option values only, unknown moods dropped. Missing parts come from
// `base`. Returns {faces, problems}.
export function normalizeFaces(input, base, schema) {
  const L = limits(schema), problems = [], faces = {};
  if (!input || typeof input !== "object") return { faces: structuredClone(base), problems: ["không có dữ liệu biểu cảm"] };
  for (const mood of L.moods) {
    const src = input[mood], b = base[mood] || DEFAULT_FACES[mood];
    const out = structuredClone(b);
    if (src && typeof src === "object") {
      for (const side of ["left", "right"]) {
        for (const f of L.fields) {
          const v = src[side]?.[f.key];
          if (v === undefined) continue;
          const n = Math.round(Number(v));
          if (!Number.isFinite(n)) { problems.push(`${mood}.${side}.${f.key}`); continue; }
          if (n < f.min || n > f.max) problems.push(`${mood}.${side}.${f.key}=${n} (giới hạn ${f.min}…${f.max})`);
          out[side][f.key] = Math.min(f.max, Math.max(f.min, n));
        }
      }
      for (const [k, allowed] of Object.entries(L.options)) {
        if (!allowed.length) {   // the robot does not know this part
          if (src[k] !== undefined && src[k] !== "none") problems.push(`${mood}.${k}=${src[k]} (robot chưa hỗ trợ, cần firmware mới)`);
          continue;
        }
        if (src[k] === undefined) continue;
        if (allowed.includes(src[k])) out[k] = src[k];
        else if (ALL_OPTIONS[k].includes(src[k])) problems.push(`${mood}.${k}=${src[k]} (robot chưa hỗ trợ, cần firmware mới)`);
        else problems.push(`${mood}.${k}=${src[k]}`);
      }
    }
    for (const [k, allowed] of Object.entries(L.options)) if (!allowed.length) delete out[k];
    faces[mood] = out;
  }
  for (const k of Object.keys(input)) if (!L.moods.includes(k)) problems.push(`biểu cảm lạ "${k}"`);
  return { faces, problems };
}

export const sameFaces = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ------------------------------------------------------ files + storage ---- */
export function toFile(name, gap, faces) {
  return JSON.stringify({ kind: FILE_KIND, version: 1, name, gap, faces }, null, 2);
}

// Throws an Error with a Vietnamese message if the text is not a face file.
export function fromFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("File không phải JSON."); }
  if (data?.kind !== FILE_KIND || typeof data.faces !== "object") throw new Error("File không phải bộ biểu cảm của Robot RuView.");
  if (data.version > 1) throw new Error("File được tạo bởi trang mới hơn, hãy tải lại trang.");
  return { name: String(data.name || "Bộ nhập từ file").slice(0, 40), gap: Number(data.gap) || null, faces: data.faces };
}

export function loadMine() {
  try { return JSON.parse(localStorage.getItem(STORE) || "[]").filter(s => s && s.faces); }
  catch { return []; }
}
export function saveMine(list) {
  localStorage.setItem(STORE, JSON.stringify(list));
}
