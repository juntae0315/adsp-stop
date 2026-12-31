import * as L from "./logic.js";
import { makeBackup, parseBackup, MAX_BACKUP_BYTES } from "./backup.js";

const KEY = "adsp.v1";
const DATA = ["data/s1.json", "data/s2.json", "data/s3.json"];
const root = document.getElementById("app");
let content = null;
let byId = new Map();
let state = load();
let view = "home"; // home | study | wrong | mock
let shown = false;
let revealedAt = 0;
let timer = null;

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return L.freshState();
  try {
    const s = JSON.parse(raw);
    if (s && s.v === 1 && s.items && s.settings) return s;
  } catch { /* 아래에서 원본을 따로 남긴다 */ }
  localStorage.setItem(`${KEY}.broken`, raw);
  return L.freshState();
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    alert("기록을 저장하지 못했어요. 휴대폰 저장 공간이나 비공개(시크릿) 모드를 확인해 주세요.");
  }
}

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
const button = (label, onclick, cls = "", disabled = false) =>
  h("button", { type: "button", class: `btn ${cls}`, onclick, disabled }, label);
const bar = (done, total) => h("progress", { max: total || 1, value: done });
const tag = (s) => h("span", { class: "tag" }, `${s}과목`);
const go = (next) => { view = next; shown = false; render(); window.scrollTo(0, 0); };
const quit = () => button("✕ 그만", () => go("home"), "quit");
const all = () => [...content.cards, ...content.questions];

function flag(id) {
  const on = !!state.flags[id];
  return h("button", {
    type: "button", class: "flag", "aria-pressed": String(on),
    onclick: () => { if (on) delete state.flags[id]; else state.flags[id] = true; save(); render(); },
  }, on ? "이상해요 표시됨" : "내용이 이상해요");
}

// --- 기록 백업·복원 ---
let manageOpen = false;
let manageMessage = "";
let offlineReady = false;

function exportRecord() {
  const url = URL.createObjectURL(new Blob([makeBackup(state)], { type: "application/json" }));
  const a = h("a", { href: url, download: `합격정거장_백업_${L.calendarDay()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  manageMessage = "백업 파일을 저장했어요. 휴대폰의 '다운로드' 폴더를 확인해 주세요.";
  render();
}

async function importRecord(file) {
  try {
    if (file.size > MAX_BACKUP_BYTES) throw new Error("파일이 너무 커요.");
    const next = parseBackup(await file.text());
    const total = Object.keys(next.items).length;
    if (!confirm(`지금 기록을 백업 파일의 기록(학습한 항목 ${total}개)으로 바꿀까요?`)) return;
    localStorage.setItem(`${KEY}.before-import`, JSON.stringify(state));
    next.session = state.session; // 오늘 하던 학습은 그대로 둬서 새 분량이 다시 나오지 않게 한다
    state = next;
    save();
    manageMessage = `불러왔어요. 학습한 항목 ${total}개.`;
  } catch (e) {
    manageMessage = e.message || "파일을 읽지 못했어요.";
  }
  render();
}

function manage() {
  const picker = h("input", {
    type: "file", accept: ".json,application/json", class: "hidden",
    onchange: (e) => { if (e.target.files[0]) importRecord(e.target.files[0]); },
  });
  return h("details", { class: "card", open: manageOpen, ontoggle: (e) => { manageOpen = e.target.open; } },
    h("summary", {}, "기록 관리"),
    h("p", { class: "sub" }, "학습 기록은 이 휴대폰에만 저장돼요. 가끔 백업해 두세요."),
    h("div", { class: "actions" }, button("백업 저장", exportRecord), button("백업 불러오기", () => picker.click())),
    picker,
    h("p", { class: "sub", role: "status" }, manageMessage),
    h("p", { class: "sub" }, offlineReady ? "✓ 인터넷 없이도 쓸 수 있어요" : "오프라인 준비가 아직 안 됐어요"));
}

function home(day) {
  const session = state.session?.day === day ? state.session : null;
  const done = session?.done;
  const p = L.plan(content, state, day);
  const left = L.daysBetween(L.calendarDay(), state.settings.examDate);
  const wrong = content.questions.filter((q) => state.wrong[q.id]).length;
  const nothing = !session && p.due.length + p.questions.length + p.cards.length === 0;
  const mockRunning = state.mock && !state.mock.result;
  return [
    h("div", { class: "top" }, h("span", {}, "합격 정거장"), h("span", {}, `연속 ${L.shownStreak(state, day)}일`)),
    h("div", { class: "card center" }, h("p", { class: "sub" }, "ADsP 시험까지"),
      h("p", { class: "dday" }, left > 0 ? `D-${left}` : left === 0 ? "D-DAY" : "시험일 지남"),
      h("label", { class: "sub" }, "시험일 ", h("input", {
        type: "date", value: state.settings.examDate,
        onchange: (e) => { if (e.target.value) { state.settings.examDate = e.target.value; save(); render(); } },
      }))),
    h("div", { class: "card" }, Object.entries(L.SUBJECTS).map(([s, name]) => {
      const list = all().filter((x) => x.s === Number(s));
      const seen = list.filter((x) => state.items[x.id]).length;
      return h("div", { class: "subject" },
        h("div", { class: "row" }, h("span", {}, `${s}과목 ${name}`),
          h("span", { class: "sub" }, list.length ? `${seen} / ${list.length}` : "준비 중")),
        bar(seen, list.length));
    })),
    h("div", { class: "card" },
      h("p", {}, done ? "오늘 학습을 마쳤어요 ✓" : nothing ? "오늘 할 학습이 없어요."
        : session ? `이어서: ${session.pos} / ${session.queue.length}`
          : `오늘: 복습 ${p.due.length} · 새 문제 ${p.questions.length} · 새 카드 ${p.cards.length}`),
      h("label", { class: "row sub" }, "하루 분량", h("select", {
        onchange: (e) => { state.settings.perDay = Number(e.target.value); save(); render(); },
      }, [5, 10, 20].map((n) => h("option", { value: n, selected: n === state.settings.perDay }, `문제 ${n} · 카드 ${n}`)))),
      session ? h("p", { class: "sub" }, "분량을 바꾸면 내일부터 적용돼요.") : null),
    manage(),
    h("p", { class: "sub center" }, "비공식 개인 학습용이며 시험 주관 기관과 관련이 없어요. 문제와 해설은 직접 만든 것으로 사람 검수 전이에요."),
    h("div", { class: "bottom column home" },
      done || nothing ? null : button(session ? "이어서 하기" : "오늘 학습 시작", () => {
        L.startSession(content, state, day);
        save();
        go("study");
      }, "fill"),
      h("div", { class: "pair" },
        button(`오답 풀기 ${wrong}`, () => { L.startWrong(content, state); save(); go("wrong"); }, "", wrong === 0),
        button(mockRunning ? "모의시험 이어서" : "모의시험", () => {
          if (!mockRunning) {
            const mock = L.startMock(content);
            const min = Math.ceil((mock.endAt - Date.now()) / 60000);
            if (!confirm(`모의시험 ${mock.queue.length}문항, ${min}분이에요. 시작하면 시간이 흘러요.`)) return;
            state.mock = mock;
            save();
          }
          go("mock");
        }))),
  ];
}

function options(q, order, { picked, onPick, reveal }) {
  return order.map((i, n) => {
    const right = reveal && i === q.answer;
    const wrong = reveal && i === picked && !right;
    const chosen = !reveal && i === picked;
    const num = q.options.length === 4 ? `${"①②③④"[n]} ` : "";
    return h("button", {
      type: "button", class: `opt${right ? " right" : ""}${wrong ? " wrong" : ""}${chosen ? " chosen" : ""}`,
      disabled: reveal, "aria-pressed": String(picked === i), onclick: () => onPick(i),
    }, `${num}${q.options[i]}${right ? "  ✓ 정답" : ""}${wrong ? "  ✗ 내 답" : ""}`);
  });
}

function explain(q, order) {
  const ox = q.options.length === 2;
  return h("div", { class: "card explain" },
    h("h3", {}, "기초 개념"), h("p", {}, q.concept),
    h("h3", {}, `정답: ${q.options[q.answer]}`), h("p", {}, q.why[ox ? 0 : q.answer]),
    ox ? null : [h("h3", {}, "다른 보기"), order.map((i, n) => (i === q.answer ? null
      : h("p", {}, h("b", {}, `${"①②③④"[n]} ${q.options[i]}: `), q.why[i])))],
    flag(q.id));
}

function player(run, day, title) {
  const item = run.queue[run.pos];
  const x = byId.get(item.id);
  if (!x) { run.pos += 1; run.done = run.pos >= run.queue.length; save(); return player(run, day, title); }
  const head = [h("div", { class: "top" }, quit(), h("span", {}, `${title} ${run.pos + 1} / ${run.queue.length}`)),
    bar(run.pos, run.queue.length)];
  const kind = { new: "새로", review: "복습", retry: "한 번 더", wrong: "오답" }[item.type];
  if (x.options) {
    const answered = run.picked !== null;
    return [
      head,
      h("div", { class: "card" }, h("div", {}, tag(x.s), h("span", { class: "sub" }, ` ${x.topic} · ${kind}`)),
        h("p", { class: "question" }, x.options.length === 2 ? `(O/X) ${x.q}` : x.q)),
      options(x, item.order, {
        picked: run.picked, reveal: answered,
        onPick: (i) => { L.answerQuestion(state, run, x, i, day); save(); render(); },
      }),
      answered ? explain(x, item.order) : null,
      h("div", { class: "bottom" }, answered ? button("다음", () => {
        L.nextQuestion(run);
        save();
        render();
        window.scrollTo(0, 0);
      }, "fill") : null),
    ];
  }
  const reveal = () => { if (!shown) { shown = true; revealedAt = Date.now(); render(); } };
  const answer = (known) => () => {
    if (Date.now() - revealedAt < 400) return; // [뜻 보기]를 두 번 누른 것은 답으로 치지 않는다
    L.answerCard(state, run, known, day);
    shown = false;
    save();
    render();
  };
  return [
    head,
    h("div", { class: "card flash", onclick: reveal },
      h("div", {}, tag(x.s), h("span", { class: "sub" }, ` 용어 카드 · ${kind}`)),
      h("p", { class: "big" }, x.term), h("p", { class: "sub", lang: "en" }, x.en),
      shown ? [h("p", { class: "mean" }, x.desc), h("p", { class: "sub" }, x.tip)]
        : h("p", { class: "sub" }, "뜻을 떠올린 뒤 눌러 보세요")),
    shown ? h("div", { class: "center" }, flag(x.id)) : null,
    h("div", { class: "bottom" }, shown
      ? [button("몰라요", answer(false)), button("알아요", answer(true), "fill")]
      : button("뜻 보기", reveal, "fill")),
  ];
}

function finished(run, day, title, extra) {
  return [
    h("h1", { class: "center" }, title),
    run.answered ? h("p", { class: "dday center" }, `${run.correct} / ${run.answered}`) : null,
    extra,
    h("div", { class: "bottom" }, button("홈으로", () => go("home"), "fill")),
  ];
}

function study(day) {
  const run = state.session;
  if (!run.done) return player(run, day, "오늘");
  L.finishStreak(state, day);
  save();
  return finished(run, day, "오늘 학습 끝!", h("p", { class: "sub center" }, `연속 ${L.shownStreak(state, day)}일째`));
}

function wrongView(day) {
  const run = state.review;
  if (!run.done) return player(run, day, "오답");
  return finished(run, day, "오답 풀기 끝", h("p", { class: "sub center" }, "틀린 문제는 오답에 남아 있어요."));
}

const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function mockView(day) {
  const mock = state.mock;
  if (!mock.result && Date.now() >= mock.endAt) { L.gradeMock(content, state, day); save(); }
  if (mock.result) return mockResult(mock);
  const item = mock.queue[mock.pos];
  const q = byId.get(item.id);
  const count = Object.keys(mock.answers).length;
  const move = (n) => { mock.pos = n; save(); render(); window.scrollTo(0, 0); };
  const submit = () => {
    const rest = mock.queue.length - count;
    if (!confirm(rest ? `안 푼 문제가 ${rest}개 있어요. 그래도 제출할까요?` : "제출할까요?")) return;
    L.gradeMock(content, state, day);
    L.finishStreak(state, day);
    save();
    render();
    window.scrollTo(0, 0);
  };
  return [
    h("div", { class: "top" }, quit(), h("span", {}, `${mock.pos + 1} / ${mock.queue.length}`),
      h("b", { id: "clock" }, clock(mock.endAt - Date.now()))),
    bar(count, mock.queue.length),
    h("div", { class: "card" }, tag(q.s), h("p", { class: "question" }, q.options.length === 2 ? `(O/X) ${q.q}` : q.q)),
    options(q, item.order, {
      picked: mock.answers[q.id] ?? null, reveal: false,
      onPick: (i) => { mock.answers[q.id] = i; save(); render(); },
    }),
    h("div", { class: "bottom column" },
      h("div", { class: "pair" },
        button("이전", () => move(mock.pos - 1), "", mock.pos === 0),
        mock.pos < mock.queue.length - 1 ? button("다음", () => move(mock.pos + 1), "fill") : button("제출", submit, "fill")),
      mock.pos < mock.queue.length - 1 ? button(`제출하기 (${count}문항 답함)`, submit, "quit") : null),
  ];
}

function mockResult(mock) {
  const r = mock.result;
  const verdict = !r.full ? "일부 과목만 본 연습 결과예요" : r.pass ? "합격 기준 통과" : "합격 기준 미달";
  return [
    h("h1", { class: "center" }, `${r.score}점`),
    h("p", { class: "center" }, verdict),
    Object.entries(r.subjects).map(([s, x]) => h("div", { class: "card row" },
      h("span", {}, `${s}과목 ${L.SUBJECTS[s]}`), h("b", {}, `${x.correct} / ${x.total}${x.fail ? " · 과락" : ""}`))),
    h("h3", {}, r.wrong.length ? `틀린 문제 ${r.wrong.length}개 (오답 풀기에 담았어요)` : "모두 맞혔어요!"),
    r.wrong.map((id) => {
      const q = byId.get(id);
      if (!q) return null;
      const mine = mock.answers[id];
      return h("details", { class: "card" }, h("summary", {}, q.q),
        h("p", { class: "sub" }, `내 답: ${mine === undefined ? "안 풀었음" : q.options[mine]}`),
        explain(q, mock.queue.find((i) => i.id === id).order));
    }),
    h("div", { class: "bottom" }, button("홈으로", () => go("home"), "fill")),
  ];
}

function render() {
  const day = L.dayKey();
  // 날짜가 바뀌면 어제 하던 학습은 접고 홈으로
  if (view === "study" && state.session?.day !== day) view = "home";
  if ((view === "wrong" && !state.review) || (view === "mock" && !state.mock)) view = "home";
  const screen = { home, study, wrong: wrongView, mock: mockView }[view];
  root.replaceChildren(...screen(day).flat(Infinity).filter(Boolean));
  clearInterval(timer);
  if (view === "mock" && !state.mock.result) {
    timer = setInterval(() => {
      const el = document.getElementById("clock");
      if (Date.now() >= state.mock.endAt) render();
      else if (el) el.textContent = clock(state.mock.endAt - Date.now());
    }, 500);
  }
}

Promise.all(DATA.map((f) => fetch(f).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })))
  .then((files) => {
    content = { cards: files.flatMap((f) => f.cards), questions: files.flatMap((f) => f.questions) };
    byId = new Map(all().map((x) => [x.id, x]));
    render();
  })
  .catch(() => { root.textContent = "문제를 불러오지 못했어요. 새로고침해 주세요."; });

document.addEventListener("visibilitychange", () => { if (!document.hidden && content) { state = load(); render(); } });
window.addEventListener("storage", (e) => { if (e.key === KEY && content) { state = load(); render(); } });

// 오프라인: 앱 파일을 휴대폰에 담아 둔다(sw.js). 저장 공간이 부족할 때 지워지지 않게 요청도 한다.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.serviceWorker.ready.then(() => {
    offlineReady = true;
    if (content && view === "home") render();
  });
}
navigator.storage?.persist?.().catch(() => {});
