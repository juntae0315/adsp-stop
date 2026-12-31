// 화면과 무관한 학습 규칙. 시험에서 그대로 불러 쓴다.
export const INTERVALS = [1, 3, 7, 14, 30];
export const REVIEW_CAP = 20;
export const PASS_TOTAL = 60;
export const EXAM = { 1: 10, 2: 10, 3: 30 };
export const SUBJECTS = { 1: "데이터 이해", 2: "데이터분석 기획", 3: "데이터분석" };
const DAY_START_HOUR = 4;

const pad = (n) => String(n).padStart(2, "0");
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function dayKey(now = new Date()) {
  return keyOf(new Date(now.getTime() - DAY_START_HOUR * 3600 * 1000));
}
// D-day 는 학습일(새벽 4시 기준)이 아니라 달력 날짜로 센다
export const calendarDay = (now = new Date()) => keyOf(now);
export function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return keyOf(new Date(y, m - 1, d + n));
}
export function daysBetween(from, to) {
  const utc = (s) => Date.UTC(...s.split("-").map((v, i) => Number(v) - (i === 1 ? 1 : 0)));
  return Math.round((utc(to) - utc(from)) / 86400000);
}

// items: 카드·문제 id 별 복습 일정, wrong: 마지막에 틀린 문제
export function freshState() {
  return {
    v: 1, settings: { perDay: 10, examDate: "2027-02-27" }, items: {}, wrong: {},
    streak: { count: 0, last: null }, session: null, review: null, mock: null, flags: {},
  };
}

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// 보기 순서를 섞어 위치로 외우지 않게 한다(OX 는 그대로)
export function optionOrder(q, rng = Math.random) {
  const order = q.options.map((_, i) => i);
  return q.options.length === 4 ? shuffle(order, rng) : order;
}

export function dueIds(state, ids, day) {
  return ids.filter((id) => state.items[id] && !state.items[id].done && state.items[id].due <= day)
    .sort((a, b) => (state.items[a].due < state.items[b].due ? -1 : state.items[a].due > state.items[b].due ? 1 : 0));
}

export function schedule(state, id, ok, day) {
  const prev = state.items[id];
  if (!ok) state.items[id] = { stage: 0, due: addDays(day, 1) };
  else {
    // 처음 맞히면 1일 뒤, 그다음부터 3·7·14·30일, 그 뒤에는 완료
    const stage = prev ? prev.stage + 1 : 0;
    state.items[id] = stage >= INTERVALS.length
      ? { stage, due: day, done: true } : { stage, due: addDays(day, INTERVALS[stage]) };
  }
}

export function plan(content, state, day) {
  const n = state.settings.perDay;
  const fresh = (list) => list.filter((x) => !state.items[x.id]).slice(0, n).map((x) => x.id);
  const due = dueIds(state, [...content.questions, ...content.cards].map((x) => x.id), day).slice(0, REVIEW_CAP);
  return { due, questions: fresh(content.questions), cards: fresh(content.cards) };
}

// 순서: 복습 → 새 문제(풀면서 이론 익히기) → 새 카드(정리)
export function startSession(content, state, day, rng = Math.random) {
  if (state.session && state.session.day === day) return state.session;
  const p = plan(content, state, day);
  const byId = new Map(content.questions.map((q) => [q.id, q]));
  const item = (id, type) => (byId.has(id)
    ? { id, type, order: optionOrder(byId.get(id), rng) } : { id, type });
  const queue = [...p.due.map((id) => item(id, "review")), ...p.questions.map((id) => item(id, "new")),
    ...p.cards.map((id) => item(id, "new"))];
  state.session = { day, queue, pos: 0, picked: null, correct: 0, answered: 0, done: queue.length === 0 };
  return state.session;
}

function step(run) {
  run.pos += 1;
  run.picked = null;
  if (run.pos >= run.queue.length) run.done = true;
}

// picked 는 원래 보기 번호
export function answerQuestion(state, run, q, picked, day) {
  if (run.done || run.picked !== null) return;
  run.picked = picked;
  run.answered += 1;
  const ok = picked === q.answer;
  if (ok) { run.correct += 1; delete state.wrong[q.id]; } else state.wrong[q.id] = true;
  schedule(state, q.id, ok, day);
}
export function nextQuestion(run) {
  if (!run.done && run.picked !== null) step(run);
}

export function answerCard(state, run, known, day) {
  if (run.done) return;
  const item = run.queue[run.pos];
  if (item.type !== "retry") schedule(state, item.id, known, day);
  if (!known && item.type !== "retry") run.queue.push({ id: item.id, type: "retry" });
  step(run);
}

export function startWrong(content, state, rng = Math.random) {
  const list = content.questions.filter((q) => state.wrong[q.id]);
  state.review = {
    queue: list.map((q) => ({ id: q.id, type: "wrong", order: optionOrder(q, rng) })),
    pos: 0, picked: null, correct: 0, answered: 0, done: list.length === 0,
  };
  return state.review;
}

// --- 모의시험: 내용이 있는 과목만, 문항당 시간은 실제와 같게(50문항 90분) ---
export function startMock(content, now = Date.now(), rng = Math.random) {
  const picked = Object.entries(EXAM).flatMap(([s, n]) =>
    shuffle(content.questions.filter((q) => q.s === Number(s)), rng).slice(0, n));
  return {
    queue: picked.map((q) => ({ id: q.id, order: optionOrder(q, rng) })),
    answers: {}, pos: 0, endAt: now + picked.length * 108 * 1000, result: null,
  };
}

export function gradeMock(content, state, day) {
  const mock = state.mock;
  if (mock.result) return mock.result;
  const byId = new Map(content.questions.map((q) => [q.id, q]));
  const subjects = {};
  const wrong = [];
  for (const { id } of mock.queue) {
    const q = byId.get(id);
    if (!q) continue;
    const row = (subjects[q.s] ??= { correct: 0, total: 0 });
    row.total += 1;
    if (mock.answers[id] === q.answer) row.correct += 1;
    else { wrong.push(id); state.wrong[id] = true; schedule(state, id, false, day); }
  }
  const total = Object.values(subjects).reduce((a, r) => a + r.total, 0);
  const correct = Object.values(subjects).reduce((a, r) => a + r.correct, 0);
  const score = total ? Math.round((correct / total) * 100) : 0;
  // 과락: 과목별 40% 미만
  for (const row of Object.values(subjects)) row.fail = row.correct * 10 < row.total * 4;
  const full = Object.keys(EXAM).every((s) => subjects[s]?.total === EXAM[s]);
  mock.result = {
    score, correct, total, subjects, wrong, full,
    pass: full && score >= PASS_TOTAL && Object.values(subjects).every((r) => !r.fail),
  };
  return mock.result;
}

export function finishStreak(state, day) {
  const s = state.streak;
  if (s.last === day) return;
  s.count = s.last === addDays(day, -1) ? s.count + 1 : 1;
  s.last = day;
}
export function shownStreak(state, day) {
  const s = state.streak;
  return s.last === day || s.last === addDays(day, -1) ? s.count : 0;
}
