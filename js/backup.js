// 학습 기록 백업 파일 만들기와 읽기. 파일은 믿지 않고 아는 항목만 골라 옮긴다.
import { freshState, INTERVALS } from "./logic.js";

export const MAX_BACKUP_BYTES = 1024 * 1024;
const ID = /^[cq][123]-[0-9a-f]{8}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const count = (v) => Number.isInteger(v) && v >= 0 && v < 100000;

export function makeBackup(state, now = new Date()) {
  const { settings, items, wrong, streak, flags } = state;
  return JSON.stringify({ app: "adsp", v: 1, exported: now.toISOString(), state: { settings, items, wrong, streak, flags } }, null, 1);
}

export function parseBackup(text) {
  const bad = () => new Error("이 앱의 백업 파일이 아니에요.");
  let data;
  try { data = JSON.parse(text); } catch { throw bad(); }
  if (!isObj(data) || data.app !== "adsp" || data.v !== 1 || !isObj(data.state)) throw bad();
  const src = data.state;
  if (!isObj(src.items) || !isObj(src.streak) || !isObj(src.settings)) throw bad();
  const out = freshState();
  if ([5, 10, 20].includes(src.settings.perDay)) out.settings.perDay = src.settings.perDay;
  if (typeof src.settings.examDate === "string" && DAY.test(src.settings.examDate)) out.settings.examDate = src.settings.examDate;
  for (const [id, x] of Object.entries(src.items)) {
    if (!ID.test(id) || !isObj(x) || !count(x.stage) || x.stage > INTERVALS.length || !DAY.test(x.due)) throw bad();
    out.items[id] = x.done === true ? { stage: x.stage, due: x.due, done: true } : { stage: x.stage, due: x.due };
  }
  const { count: c, last } = src.streak;
  if (!count(c) || !(last === null || DAY.test(last))) throw bad();
  out.streak = { count: c, last };
  for (const key of ["wrong", "flags"]) {
    if (!isObj(src[key])) continue;
    for (const id of Object.keys(src[key])) if (ID.test(id) && src[key][id] === true) out[key][id] = true;
  }
  return out;
}
