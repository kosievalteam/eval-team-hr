"use strict";

const state = {
  data: null,
  page: "dashboard",
  dashDate: null,
  leaveTab: "list",
  leaveFilter: { name: "", category: "", month: "", period: "all" },
  calMonth: null,
  taskTab: "week",
  weekIdx: 0,
  taskArea: "",
  taskQuery: "",
  pWeek: 0,
  pOwner: "",
  pStatus: "",
  user: null,
  rvFilter: { kind: "", field: "", who: "", stage: "_open", q: "", sort: ["accepted", -1] },
};

const PAGES = { dashboard: "대시보드", notices: "공지사항", events: "팀 일정", tasks: "팀주간업무", personal: "개인별업무", orders: "업무 요청", reviews: "협의검토", duty: "업무분장", minutes: "회의록", ideas: "아이디어 인벤토리", pclog: "공용 PC 사용대장", supply: "사무용품 신청대장", admlog: "사용 로그", leave: "복무관리" };
const LEAVE_CATS = ["연차", "오전반차", "오후반차", "공가"];
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const $ = (s, el = document) => el.querySelector(s);
// 선 아이콘(lucide 모양, 16px·선 1.5) — 버튼 안의 이전·다음 화살표
const ICON = {
  prev: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  next: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
  cal: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  clip: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
};

/* ------------------------------------------------------------ utils */
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function iso(d) {
  const z = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
function parseIso(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); }
function fmtDate(s, withDow = true) {
  const d = parseIso(s);
  return `${d.getMonth() + 1}/${d.getDate()}` + (withDow ? `(${DOW[d.getDay()]})` : "");
}
function fmtLong(s) {
  const d = parseIso(s);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`;
}
function fmtPeriod(e) { return e.start === e.end ? fmtDate(e.start) : `${fmtDate(e.start)} ~ ${fmtDate(e.end)}`; }
function fmtDays(n) {
  if (!n) return "0일";
  const hpd = state.data.hours_per_day || 8;
  const whole = Math.floor(n + 1e-9);
  const hours = Math.round((n - whole) * hpd * 10) / 10;
  if (!hours) return `${whole}일`;
  return whole ? `${whole}일 ${hours}시간` : `${hours}시간`;
}
function isOffDay(s) {
  const d = parseIso(s).getDay();
  return d === 0 || d === 6 || !!state.data.holidays[s];
}
function entryStatus(e) {
  const t = state.data.today;
  if (e.start > t) return "예정";
  if (e.end < t) return "완료";
  return "진행중";
}
function shortLabel(e) {
  if (e.category === "시간단위" || e.category === "기타") {
    return e.label.replace(/시간단위휴가/g, "시간").replace(/대외활동/g, "외부");
  }
  return e.category;
}
function pill(cls, text) { return `<span class="pill ${cls}">${esc(text)}</span>`; }
// 사람 동그라미(이름 뒤 두 글자) — 업무분장 표와 같은 모양을 여러 화면에서 쓴다
function avatar(name, cls = "") { return name ? `<span class="av ${cls}">${esc(String(name).slice(-2))}</span>` : ""; }
function who(name) { return `<span class="who-cell">${avatar(name)}<b>${esc(name)}</b></span>`; }
// 업무영역 색(업무분장 표와 같은 순서): 성과평가 · 사전협의 · 현황조사 · 만족도조사, 그 밖은 회색
function areaCls(a) {
  const i = ["성과평가", "사전협의", "현황조사", "만족도"].findIndex(k => String(a || "").includes(k));
  return i < 0 ? "a-etc" : "a" + i;
}

/* ------------------------------------------------------------ data */
// 엑셀 데이터: 로컬은 /api/data(엑셀 직접), 웹(GitHub Pages)은 배포 때 올린 Supabase 스냅샷.
// 공지·웹 입력(휴가·주간업무·개인업무·협의검토)은 두 경우 모두 Supabase에서 읽고 쓴다.
const STATIC = !!window.HR_STATIC;
const SUPABASE_URL = "https://shlaohieozqanatatlzf.supabase.co";  // evalteam_HR (HR앱 전용)
const SUPABASE_KEY = "sb_publishable_4ewcesIWvPxP1JL2ck7jvw_hcbWcS68";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
// 이 Supabase 프로젝트는 여러 앱이 함께 쓴다. 가입 확인·비밀번호 재설정 메일이 다른 앱(Site URL)이 아니라
// 지금 보고 있는 HR앱 주소로 돌아오게 지정한다(Supabase › Authentication › URL Configuration › Redirect URLs에 등록 필요).
const APP_URL = location.origin + location.pathname;
// 재설정 메일 링크로 들어오면 로그인된 상태가 되므로, 바로 새 비밀번호를 정하게 한다.
let pendingPwReset = false;
sb.auth.onAuthStateChange(ev => {
  if (ev !== "PASSWORD_RECOVERY") return;
  pendingPwReset = true;
  if (state.user) askNewPassword();
});
function askNewPassword() {
  pendingPwReset = false;
  setTimeout(() => $("#userBox [data-act=pw]")?.click(), 0);
}

async function must(q) {
  const { data, error } = await q;
  if (error) throw new Error(error.code === "42501" ? "권한이 없습니다. 본인이 작성한 항목만 수정할 수 있습니다." : error.message);
  return data;
}
function canEdit(row) { return !!state.user && (state.user.admin || (row.created_by || "").toLowerCase() === state.user.email); }

/* 로그인 */
function loginGate(message) {
  return new Promise(resolve => {
    let gate = $("#pwGate");
    if (!gate) {
      gate = document.createElement("div");
      gate.id = "pwGate";
      document.body.appendChild(gate);
    }
    let mode = "login";  // login | signup | reset
    const draw = msg => {
      const links = { login: [["signup", "계정이 없나요? 가입하기"], ["reset", "비밀번호를 잊었나요?"]],
        signup: [["login", "로그인으로 돌아가기"]], reset: [["login", "로그인으로 돌아가기"]] }[mode];
      gate.innerHTML = `<form class="gate-box">
        <div class="brand-logo"><img src="kosi_logo.png" alt="KOSI" onerror="this.replaceWith('KOSI')"></div>
        <h2>정책평가팀 HR 관리</h2>
        ${mode === "signup" ? `<p class="muted small">처음 쓰는 경우 @kosi.re.kr 이메일로 가입하세요.</p>` : ""}
        ${mode === "reset" ? `<p class="muted small">가입한 이메일로 비밀번호 재설정 링크를 보냅니다.</p>` : ""}
        <input type="email" name="email" placeholder="이메일 (@kosi.re.kr)" autocomplete="username" required>
        ${mode === "reset" ? "" : `<input type="password" name="pw" placeholder="비밀번호${mode === "signup" ? " (6자 이상)" : ""}" autocomplete="${mode === "login" ? "current-password" : "new-password"}" minlength="6" required>`}
        <div class="gate-msg">${esc(msg || "")}</div>
        <button class="btn-pri">${{ login: "로그인", signup: "가입하기", reset: "재설정 메일 보내기" }[mode]}</button>
        ${links.map(([m, t]) => `<button type="button" class="link-btn" data-mode="${m}">${t}</button>`).join("")}</form>`;
      gate.hidden = false;
      const f = $("form", gate);
      f.email.focus();
      gate.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { mode = b.dataset.mode; draw(""); });
      f.onsubmit = async ev => {
        ev.preventDefault();
        const btn = $(".btn-pri", f);
        btn.disabled = true;
        const email = f.email.value.trim().toLowerCase(), password = f.pw?.value;
        try {
          if (mode === "reset") {
            const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: APP_URL });
            if (error) throw error;
            mode = "login"; draw("재설정 메일을 보냈습니다. 메일의 링크를 누르면 이 화면에서 새 비밀번호를 정할 수 있습니다."); return;
          } else if (mode === "signup") {
            const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: APP_URL } });
            if (error) throw error;
            if (!data.session) { mode = "login"; draw("가입 확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요."); return; }
          } else {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) throw error;
          }
          gate.hidden = true;
          resolve();
        } catch (err) {
          const m = String(err.message || err);
          $(".gate-msg", gate).textContent =
            /invalid login/i.test(m) ? "이메일 또는 비밀번호가 올바르지 않습니다." :
            /kosi\.re\.kr/.test(m) || /database error/i.test(m) ? "@kosi.re.kr 이메일만 가입할 수 있습니다." :
            /already registered/i.test(m) ? "이미 가입된 이메일입니다. 로그인하세요." :
            /email not confirmed/i.test(m) ? "가입 확인 메일의 링크를 먼저 눌러 주세요." : m;
          btn.disabled = false;
        }
      };
    };
    draw(message);
  });
}

async function ensureUser() {
  for (let msg = ""; ;) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { await loginGate(msg); continue; }
    const email = session.user.email.toLowerCase();
    const rows = await must(sb.from("hr_members").select("name,is_admin,log_viewer").eq("email", email).eq("active", true));
    if (rows.length) return { email, name: rows[0].name, admin: rows[0].is_admin, logViewer: !!rows[0].log_viewer };
    await sb.auth.signOut();
    msg = `${email} 계정은 팀원 명단에 없습니다. 관리자에게 등록을 요청하세요.`;
  }
}

/* 휴가 구분 해석 (server.py classify와 같은 규칙) */
const TIME_RE = /(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})/;
function classify(raw, hpd) {
  let deduct = 0, trip = false;
  const cats = [];
  String(raw).split(",").map(s => s.trim()).filter(Boolean).forEach(part => {
    const tm = part.match(TIME_RE);
    if (part.startsWith("연차")) { cats.push("연차"); deduct += 1; }
    else if (part.includes("오전반차")) { cats.push("오전반차"); deduct += 0.5; }
    else if (part.includes("오후반차")) { cats.push("오후반차"); deduct += 0.5; }
    else if (part.startsWith("시간")) {
      cats.push("시간단위");
      if (tm) deduct += Math.max(0, (+tm[3] * 60 + +tm[4] - +tm[1] * 60 - +tm[2]) / 60) / hpd;
    }
    else if (/^(공가|병가|경조)/.test(part)) cats.push("공가");
    else if (/출장/.test(part)) { cats.push("출장"); trip = true; }
    else if (/대외활동|외근|교육/.test(part)) { cats.push("외부활동"); trip = true; }  // 근무현황에 '외부활동'으로 표시
    else cats.push("기타");
  });
  const category = ["연차", "오전반차", "오후반차", "공가", "시간단위", "출장", "외부활동", "기타"].find(c => cats.includes(c)) || "기타";
  return { category, perDay: Math.round(deduct * 10000) / 10000, trip, label: String(raw).trim() };
}
function businessDays(start, end, holidays) {
  const out = [];
  for (let x = start; x <= end; x = addDays(x, 1)) {
    const dow = parseIso(x).getDay();
    if (dow !== 0 && dow !== 6 && !holidays[x]) out.push(x);
  }
  return out;
}

// 엑셀 근태 줄의 열쇠: 이름|시작일|종료일|구분(원문). 엑셀 행번호는 줄을 끼워 넣으면 바뀌므로 내용으로 찾는다.
const leaveKey = e => [e.name, e.start, e.end, e.label].join("|");
// 웹 입력 항목의 id는 엑셀 행번호와 겹치지 않게 1,000,000을 더한다(정렬용).
const WEB_ID = 1e6;

async function fetchBase() {
  if (!STATIC) return await (await fetch("/api/data", { cache: "no-store" })).json();
  const rows = await must(sb.from("hr_snapshot").select("data,updated_at").eq("id", "main"));
  if (!rows.length) throw new Error("아직 배포된 엑셀 데이터가 없습니다. 관리자 PC에서 '배포.bat'을 실행하세요.");
  return Object.assign(rows[0].data, { errors: [] });
}

async function fetchWeb() {
  const [notices, pclog, leave, weeks, weekly, tasks, review, duty, events, supply, minutes, orders, taskFiles, ideas, ideaLikes, ideaComments] = await Promise.all([
    must(sb.from("hr_notices").select("*")),
    must(sb.from("hr_pc_log").select("*")),
    must(sb.from("hr_leave").select("*")),
    must(sb.from("hr_weeks").select("*").order("sort", { ascending: false })),
    must(sb.from("hr_weekly").select("*").order("id")),
    must(sb.from("hr_tasks").select("*").order("id")),
    must(sb.from("hr_review").select("*")),
    must(sb.from("hr_duty").select("*")),
    must(sb.from("hr_events").select("*").order("start_date")),
    must(sb.from("hr_supply").select("*")),
    must(sb.from("hr_minutes").select("*")),
    state.user?.admin ? must(sb.from("hr_orders").select("*")) : [],  // 업무 요청은 팀장(관리자)만(DB 규칙)
    must(sb.from("hr_task_files").select("*").order("id")),  // 개인별업무 결과물 파일: 팀장·담당자 것만 읽힘(DB 규칙)
    must(sb.from("hr_ideas").select("*")),
    must(sb.from("hr_idea_likes").select("idea_id,email,name")),
    must(sb.from("hr_idea_comments").select("*").order("id")),
  ]);
  return { notices, pclog, leave, weeks, weekly, tasks, review, duty, events, supply, minutes, orders, taskFiles, ideas, ideaLikes, ideaComments };
}

function merge(d, web) {
  const hpd = d.hours_per_day || 8;
  const names = new Set(d.members.map(m => m.name));
  d.notices = web.notices;
  d.pclog = web.pclog;
  d.supply = web.supply;
  d.minutes = web.minutes;
  d.orders = web.orders;
  d.ideas = web.ideas;
  d.ideaLikes = web.ideaLikes;
  d.ideaComments = web.ideaComments;
  d.taskFiles = {};  // 원래 업무 id(coalesce(origin_id, id)) → 파일들
  web.taskFiles.forEach(f => (d.taskFiles[f.task_root] ||= []).push(f));
  d.duty = web.duty[0] || null;
  d.events = web.events;  // 평가팀 주요 일정

  // 엑셀 근태를 웹에서 고치면 웹 기록(replaces = 엑셀 줄 열쇠)이 그 줄을 대신한다. hidden = 삭제 표시.
  const replaced = new Set(web.leave.map(r => r.replaces).filter(Boolean));
  d.entries = d.entries.filter(e => !replaced.has(leaveKey(e)));
  web.leave.filter(r => names.has(r.name) && !r.hidden).forEach(r => {
    const c = classify(r.kind, hpd);
    const dates = businessDays(r.start_date, r.end_date, d.holidays);
    d.entries.push({
      id: WEB_ID + r.id, wid: r.id, web: true, created_by: r.created_by, kind: r.kind, replaces: r.replaces || null,
      name: r.name, start: r.start_date, end: r.end_date, category: c.category, label: c.label, trip: c.trip,
      note: r.note, workdays: dates.length, deduct: Math.round(c.perDay * dates.length * 10000) / 10000, dates,
    });
  });

  // 주간업무는 모두 웹(Supabase)에서 작성한다. hr_weeks.id = 주차 키(엑셀에서 가져온 주차는 시트명).
  const week = r => ({ sheet: r.id, title: r.title, status: r.status, progress_label: r.progress_label,
    plan_label: r.plan_label, start: r.start_date || "", end: r.end_date || "", created_by: r.created_by });
  d.weeks = web.weeks.filter(r => r.kind === "plan").map(r => ({ ...week(r), items: [] }));
  d.personal = web.weeks.filter(r => r.kind === "report").map(r => ({ ...week(r), tasks: [] }));

  const weekBySheet = Object.fromEntries(d.weeks.map(w => [w.sheet, w]));
  web.weekly.forEach(r => {
    const w = weekBySheet[r.sheet];
    if (w) w.items.push({ area: r.area, progress: r.progress, plan: r.plan, key: r.key, author: r.author,
      written: r.written || r.updated_at.slice(5, 10).replace("-", "/"), reviewed: r.reviewed, stats: r.stats || null,
      wid: r.id, created_by: r.created_by });
  });

  const pBySheet = Object.fromEntries(d.personal.map(w => [w.sheet, w]));
  web.tasks.filter(r => names.has(r.owner)).forEach(r => {
    const w = pBySheet[r.sheet];
    if (w) w.tasks.push({ owner: r.owner, name: r.name, content: r.content, priority: r.priority, status: r.status,
      start: r.start_date || "", due: r.due || "", done: r.done || "", result: r.result, memo: r.memo,
      wid: r.id, root: r.origin_id || r.id, created_by: r.created_by, hidden: !!r.hidden });
  });

  const ov = Object.fromEntries(web.review.map(r => [r.no, r]));
  d.reviews = d.reviews || { file: "", rows: [] };
  d.reviews.rows.forEach(row => {
    row.xl = Object.fromEntries(REVIEW_EDIT.map(k => [k, row[k]]));
    row.ov = {};
    const o = ov[row.no];
    if (!o) return;
    REVIEW_EDIT.forEach(k => { if (o[k] != null) { row[k] = o[k]; row.ov[k] = true; } });
    row.ovBy = o.updated_by; row.ovAt = o.updated_at;
  });
  return d;
}

// '오늘'과 사용/예정 연차를 보는 사람 기준으로 다시 계산한다(웹 입력 휴가 포함).
function rebaseToday(d) {
  d.today = iso(new Date());
  d.members.forEach(m => {
    let used = 0, planned = 0;
    d.entries.filter(e => e.name === m.name && e.deduct && e.dates.length).forEach(e => {
      const per = e.deduct / e.dates.length;
      e.dates.forEach(x => (x <= d.today ? (used += per) : (planned += per)));
    });
    m.used = Math.round((used + (m.prior_used || 0)) * 100) / 100;
    m.planned = Math.round(planned * 100) / 100;
    m.remaining = typeof m.total === "number" ? Math.round((m.total - m.used - m.planned) * 100) / 100 : null;
  });
  return d;
}

async function load(manual) {
  const btn = $("#btnReload");
  btn.disabled = true; btn.textContent = "읽는 중…";
  try {
    if (!state.user) {
      state.user = await ensureUser();
      logUse("접속", /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "휴대폰" : "PC", "");
      logUse("화면", PAGES[state.page] || "", "");
      renderUser();
      if (pendingPwReset) askNewPassword();
    }
    const [base, web] = await Promise.all([fetchBase(), fetchWeb()]);
    state.data = rebaseToday(merge(base, web));
    if (!state.dashDate || !manual && state.dashDate === state.prevToday) state.dashDate = state.data.today;
    state.prevToday = state.data.today;
    if (!state.calMonth) state.calMonth = state.data.today.slice(0, 7);
    render();
  } catch (err) {
    showErrors([STATIC ? `데이터를 불러오지 못했습니다. (${err.message || err})`
      : `서버 또는 Supabase에 연결할 수 없습니다. 'HR앱 실행.bat'으로 서버를 실행했는지 확인하세요. (${err.message || err})`]);
  } finally {
    btn.disabled = false; btn.textContent = STATIC ? "새로고침" : "엑셀 새로고침";
  }
}
function showErrors(list) {
  const box = $("#errorBox");
  box.hidden = !list.length;
  box.textContent = list.join("\n");
}

function renderUser() {
  const u = state.user;
  document.querySelectorAll(".admin-only").forEach(x => (x.hidden = !u.logViewer));
  document.querySelectorAll(".lead-only").forEach(x => (x.hidden = !u.admin));
  $("#userBox").innerHTML = `<div class="who"><b>${esc(u.name)}</b>${u.admin ? ` <span class="small">관리자</span>` : ""}</div>
    <button class="link-btn" data-act="pw">비밀번호 변경</button> · <button class="link-btn" data-act="out">로그아웃</button>`;
  $("#userBox [data-act=out]").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  $("#userBox [data-act=pw]").onclick = () => openForm({
    title: "비밀번호 변경",
    fields: [{ name: "pw", label: "새 비밀번호 (6자 이상)", type: "password", required: true }],
    onSave: async v => {
      if (v.pw.length < 6) throw new Error("6자 이상 입력하세요.");
      const { error } = await sb.auth.updateUser({ password: v.pw });
      if (error) throw error;
      alert("비밀번호를 변경했습니다. 사업정보 검색 시스템도 같은 비밀번호로 로그인합니다.");
    },
    noReload: true,
  });
}

/* ------------------------------------------------------------ 입력 대화상자 */
// fields: {name,label,type,options,required,rows,placeholder,list,help} — 배열로 묶으면 한 줄에 둘씩 놓는다.
function openForm({ title, fields, data = {}, onSave, onDelete, deleteLabel = "삭제", noReload }) {
  const dlg = $("#formDialog");
  const one = f => {
    const v = data[f.name] ?? f.value ?? "";
    const req = f.required ? "required" : "";
    let input;
    if (f.type === "note") return `<p class="small muted">${esc(f.help)}</p>`;
    if (f.type === "textarea") input = `<textarea name="${f.name}" rows="${f.rows || 4}" ${req} placeholder="${esc(f.placeholder || "")}">${esc(v)}</textarea>`;
    else if (f.type === "select") input = `<select name="${f.name}" ${req}>${f.options.map(o => {
      const [val, lbl] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(val)}" ${String(val) === String(v) ? "selected" : ""}>${esc(lbl)}</option>`;
    }).join("")}</select>`;
    // checks: 여러 개를 고르는 체크박스 묶음. 값은 "가, 나"처럼 쉼표로 이은 글자. 보기는 "글자" 또는 [값, 보이는 글자]
    else if (f.type === "checks") {
      const on = new Set(splitNames(v));
      return `<div class="chk-group"><span>${esc(f.label)}</span><div class="chk-list">${f.options.map(o => {
        const [val, lbl] = Array.isArray(o) ? o : [o, o];
        return `<label class="chk-pill"><input type="checkbox" name="${f.name}" value="${esc(val)}" ${on.has(val) ? "checked" : ""}>${esc(lbl)}</label>`;
      }).join("")}</div></div>`;
    }
    // rows: 행을 더하고 지우는 작은 표. 값은 [{열 key: 값}] (모든 칸이 빈 행은 버림)
    else if (f.type === "rows") {
      const rows = Array.isArray(v) && v.length ? v : [{}];
      return `<div class="rows-field" data-rows="${f.name}"><span>${esc(f.label)}</span>
        <div class="table-wrap"><table class="rows-tbl"><thead><tr>${f.columns.map(c => `<th${c.width ? ` style="width:${c.width}"` : ""}>${esc(c.label)}</th>`).join("")}<th></th></tr></thead>
        <tbody>${rows.map(r => rowsLine(f, r)).join("")}</tbody></table></div>
        <button type="button" class="btn-sm" data-row-add>+ 행 추가</button>${f.help ? ` <span class="small muted">${esc(f.help)}</span>` : ""}</div>`;
    }
    // file: 파일 고르기(여러 개). 값은 File 배열
    else if (f.type === "file") input = `<input name="${f.name}" type="file" multiple>`;
    else if (f.type === "checkbox") return `<label class="chk"><input type="checkbox" name="${f.name}" ${v ? "checked" : ""}> ${esc(f.label)}</label>`;
    else input = `<input name="${f.name}" type="${f.type || "text"}" value="${esc(v)}" ${req} placeholder="${esc(f.placeholder || "")}" ${f.list ? `list="dl-${f.name}"` : ""}>`
      + (f.list ? `<datalist id="dl-${f.name}">${f.list.map(o => `<option value="${esc(o)}">`).join("")}</datalist>` : "");
    return `<label>${esc(f.label)}${input}${f.help ? `<span class="small">${esc(f.help)}</span>` : ""}</label>`;
  };
  dlg.innerHTML = `<form method="dialog" class="dlg">
    <h3>${esc(title)}</h3>
    ${fields.map(f => Array.isArray(f) ? `<div class="row2">${f.map(one).join("")}</div>` : one(f)).join("")}
    <div class="form-msg"></div>
    <div class="dlg-actions">
      ${onDelete ? `<button type="button" class="btn-sec danger" data-del style="margin-right:auto">${esc(deleteLabel)}</button>` : ""}
      <button value="cancel" class="btn-sec" formnovalidate>취소</button>
      <button value="save" class="btn-pri">저장</button>
    </div></form>`;
  const form = $("form", dlg);
  const run = async fn => {
    form.querySelectorAll("button").forEach(b => (b.disabled = true));
    try {
      await fn();
      dlg.close();
      if (!noReload) await load();
    } catch (err) {
      $(".form-msg", form).textContent = err.message || String(err);
      form.querySelectorAll("button").forEach(b => (b.disabled = false));
    }
  };
  form.onsubmit = ev => {
    if (ev.submitter?.value !== "save") return;
    ev.preventDefault();
    const v = {};
    fields.flat().filter(f => f.type !== "note").forEach(f => {
      if (f.type === "checks") {
        v[f.name] = [...form.querySelectorAll(`input[name="${f.name}"]:checked`)].map(x => x.value).join(", ");
        return;
      }
      if (f.type === "rows") {
        v[f.name] = [...form.querySelectorAll(`[data-rows="${f.name}"] tbody tr`)]
          .map(tr => Object.fromEntries(f.columns.map(c => [c.key, (tr.querySelector(`[data-col="${c.key}"]`)?.value || "").trim()])))
          .filter(r => f.columns.some(c => !c.fill && r[c.key]));
        return;
      }
      const el = form.elements[f.name];
      v[f.name] = f.type === "checkbox" ? el.checked : f.type === "file" ? [...el.files] : el.value.trim();
    });
    run(() => onSave(v));
  };
  if (onDelete) $("[data-del]", form).onclick = () => { if (confirm(`${deleteLabel}할까요?`)) run(onDelete); };
  fields.flat().filter(f => f.type === "rows").forEach(f => {
    const box = form.querySelector(`[data-rows="${f.name}"]`), body = $("tbody", box);
    $("[data-row-add]", box).onclick = () => { body.insertAdjacentHTML("beforeend", rowsLine(f, {})); body.lastElementChild.querySelector("input,select")?.focus(); };
    // 표 붙여넣기: 한글·엑셀·웹에서 복사한 표(또는 '조치 사항/담당/기한' 머리글 뒤에 한 칸씩 줄바꿈된 글)를 여러 행으로 채운다
    body.addEventListener("paste", ev => {
      const rows = pastedRows(ev.clipboardData, f);
      if (!rows) return;  // 한 칸짜리 글은 보통 붙여넣기
      ev.preventDefault();
      let tr = ev.target.closest("tr");
      const blank = x => [...x.querySelectorAll("[data-col]")].every(i => i.tagName === "SELECT" || !i.value.trim());
      rows.forEach((r, i) => {
        const html = rowsLine(f, r);
        if (i === 0 && blank(tr)) { tr.insertAdjacentHTML("afterend", html); const n = tr.nextElementSibling; tr.remove(); tr = n; }
        else { tr.insertAdjacentHTML("afterend", html); tr = tr.nextElementSibling; }
      });
      $(".form-msg", form).textContent = `표에서 ${rows.length}행을 넣었습니다. 확인 후 저장하세요.`;
    });
    body.addEventListener("change", ev => {
      if (!ev.target.matches(".pick-hidden") || !ev.target.value) return;
      ev.target.parentNode.querySelector("[data-col]").value = ev.target.value;
    });
    body.addEventListener("click", ev => {
      const pk = ev.target.closest("[data-pick]");
      if (pk) {
        const d = pk.nextElementSibling, cur = pk.previousElementSibling.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(cur)) d.value = cur;
        try { d.showPicker(); } catch { d.focus(); d.click(); }
        return;
      }
      const x = ev.target.closest("[data-row-del]");
      if (!x) return;
      x.closest("tr").remove();
      if (!body.children.length) body.insertAdjacentHTML("beforeend", rowsLine(f, {}));
    });
  });
  dlg.showModal();
}
// 붙여넣은 표 → [{열 key: 값}]. 머리글(열 label 또는 c.alias)이 있으면 그 순서로, 없으면 표의 열 순서로 맞춘다.
function pastedRows(cd, f) {
  const clean = x => String(x || "").replace(/\s+/g, " ").trim();
  let grid = null;
  const html = cd.getData("text/html");
  if (/<table/i.test(html)) {
    const t = new DOMParser().parseFromString(html, "text/html").querySelector("table");
    grid = [...t.rows].map(tr => [...tr.cells].map(td => clean(td.textContent)));
  } else {
    const lines = cd.getData("text/plain").split(/\r?\n/);
    if (lines.some(l => l.includes("\t"))) grid = lines.filter(l => l.trim()).map(l => l.split("\t").map(clean));
    else {
      // 머리글이 한 줄에 하나씩 오고 값도 한 줄에 하나씩 오는 글(표를 글로 복사한 경우)
      const ls = lines.map(clean).filter(Boolean);
      let k = 0;
      while (k < ls.length && colOf(f, ls[k])) k++;
      if (k >= 2 && ls.length > k) {
        grid = [ls.slice(0, k)];
        for (let i = k; i < ls.length; i += k) grid.push(ls.slice(i, i + k));
      }
    }
  }
  grid = (grid || []).filter(r => r.some(Boolean));
  if (!grid.length || (grid.length === 1 && grid[0].length < 2)) return null;
  const head = grid[0].map(h => colOf(f, h));
  const hasHead = head.filter(Boolean).length >= 2;
  const keys = hasHead ? head.map(c => c?.key) : f.columns.map(c => c.key);
  return (hasHead ? grid.slice(1) : grid).map(cells => {
    const r = {};
    cells.forEach((v, i) => { if (keys[i] && v) r[keys[i]] = v; });
    f.columns.filter(c => c.type === "select" && r[c.key] && !c.options.includes(r[c.key])).forEach(c => delete r[c.key]);
    return r;
  }).filter(r => Object.keys(r).length);
}
const colOf = (f, h) => {
  const n = String(h || "").replace(/[\s·:]/g, "");
  return n && f.columns.find(c => [c.label, ...(c.alias || [])].some(a => a.replace(/[\s·:]/g, "") === n));
};
// 'rows' 필드의 한 행. 열 type: text(기본)·date·select(options), list는 입력 도우미(datalist) 목록
function rowsLine(f, r) {
  const cell = c => {
    const v = r[c.key] ?? (c.fill || "");
    // datetext: 글자로 적거나(예: 차기 회의 전) 달력 버튼으로 날짜를 고른다(YYYY-MM-DD로 들어감)
    if (c.type === "datetext") return `<div class="datetext"><input data-col="${c.key}" value="${esc(v)}" placeholder="${esc(c.placeholder || "")}"${c.list ? ` list="dl-${f.name}-${c.key}"` : ""}>`
      + `<button type="button" class="btn-sm" data-pick title="달력에서 날짜 고르기">${ICON.cal}</button><input type="date" class="pick-hidden" tabindex="-1" aria-hidden="true"></div>`
      + (c.list ? `<datalist id="dl-${f.name}-${c.key}">${c.list.map(o => `<option value="${esc(o)}">`).join("")}</datalist>` : "");
    if (c.type === "select") return `<select data-col="${c.key}">${c.options.map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    return `<input data-col="${c.key}" type="${c.type || "text"}" value="${esc(v)}" placeholder="${esc(c.placeholder || "")}"${c.list ? ` list="dl-${f.name}-${c.key}"` : ""}>`
      + (c.list ? `<datalist id="dl-${f.name}-${c.key}">${c.list.map(o => `<option value="${esc(o)}">`).join("")}</datalist>` : "");
  };
  return `<tr>${f.columns.map(c => `<td>${cell(c)}</td>`).join("")}<td><button type="button" class="btn-sm danger" data-row-del title="이 행 지우기">×</button></td></tr>`;
}
// 관리자는 다른 팀원 이름으로도 입력할 수 있다.
function whoField(name, label, cur) {
  const me = cur || state.user.name;
  return { name, label, type: "select", options: state.user.admin ? state.data.members.map(m => m.name) : [me], value: me };
}
function webTag(x) { return x.web ? ` <span class="pill web" title="웹 입력${x.created_by ? " · " + esc(x.created_by) : ""}">웹</span>` : ""; }
const nullIfEmpty = v => v || null;
const splitNames = s => String(s || "").split(/\s*[,·/]\s*/).map(x => x.trim()).filter(Boolean);

/* ------------------------------------------------------------ status per day */
function dayStatus(day) {
  const { members, entries } = state.data;
  const byName = {};
  entries.filter(e => e.start <= day && day <= e.end).forEach(e => (byName[e.name] ||= []).push(e));
  const res = { work: [], trip: [], leave: [] };
  members.forEach(m => {
    const es = byName[m.name] || [];
    const lv = es.find(e => LEAVE_CATS.includes(e.category));
    const tr = es.find(e => e.trip);
    if (lv) res.leave.push({ m, e: lv });
    else if (tr) res.trip.push({ m, e: tr });
    else res.work.push({ m, e: es[0] || null });
  });
  return res;
}

/* ------------------------------------------------------------ render root */
function render() {
  const d = state.data;
  if (!d) return;
  showErrors(d.errors || []);
  $("#teamName").textContent = d.team_name;
  document.title = `${d.team_name} HR`;
  $("#todayLabel").textContent = fmtLong(d.today);
  $("#syncInfo").textContent = `${STATIC ? "웹 데이터 기준" : "엑셀 동기화"} ${d.generated.slice(5, 16)}`;
  const fresh = d.notices.filter(n => n.date >= addDays(d.today, -7)).length;
  $("#navNotice").textContent = fresh || "";

  document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("active", a.dataset.page === state.page));
  if (state.page === "admlog" && !state.user?.logViewer) state.page = "dashboard";  // 사용 로그는 열람 권한자만
  if (state.page === "orders" && !state.user?.admin) state.page = "dashboard";     // 업무 요청은 팀장(관리자)만
  Object.keys(PAGES).forEach(p => ($("#page-" + p).hidden = p !== state.page));
  $("#pageTitle").textContent = PAGES[state.page];
  ({ dashboard: renderDashboard, notices: renderNotices, events: renderEvents, duty: renderDuty, tasks: renderTasks, personal: renderPersonal, orders: renderOrders, reviews: renderReviews, pclog: renderPcLog, supply: renderSupply, minutes: renderMinutes, ideas: renderIdeas, admlog: renderAdmLog, leave: renderLeave })[state.page]();
}

/* ------------------------------------------------------------ dashboard */
function renderDashboard() {
  const d = state.data;
  const day = state.dashDate;
  const st = dayStatus(day);
  const off = isOffDay(day);
  const holidayName = d.holidays[day];

  const chip = (x, note) => `<span class="chip">${avatar(x.m.name)}${esc(x.m.name)}${note ? ` <small>${esc(note)}</small>` : ""}</span>`;
  const col = (title, cls, list, noteFn) => `
    <div class="board-col ${cls}">
      <h3><span>${title}</span><span class="bc-n">${list.length}명</span></h3>
      <div class="chips">${list.length ? list.map(x => chip(x, noteFn(x))).join("") : `<span class="empty">없음</span>`}</div>
    </div>`;


  $("#page-dashboard").innerHTML = `
    <div class="card">
      <div class="card-h">
        <h2>오늘의 근무현황</h2><span class="sub">${esc(fmtLong(day))}</span>
        <div class="right datenav">
          <button data-act="prev" title="이전 근무일" aria-label="이전 근무일">${ICON.prev}</button>
          <input type="date" id="dashDate" value="${day}">
          <button data-act="next" title="다음 근무일" aria-label="다음 근무일">${ICON.next}</button>
          <button data-act="today">오늘</button>
        </div>
      </div>
      ${off ? `<div class="holiday-banner">${holidayName ? esc(holidayName) : "주말"} — 근무일이 아닙니다</div>` : `
      <div class="board mt">
        ${col("출근", "bc-work", st.work, x => x.e ? shortLabel(x.e) : "")}
        ${col("출장·외부활동", "bc-trip", st.trip, x => shortLabel(x.e))}
        ${col("휴가", "bc-leave", st.leave, x => x.e.category)}
      </div>`}
    </div>

    ${dashEvents()}

    <div class="card mt">${leaveCalendar(true)}</div>`;

  const page = $("#page-dashboard");
  bindCalendar(page, renderDashboard);
  page.querySelectorAll("[data-act]").forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === "today") state.dashDate = d.today;
    else {
      let x = state.dashDate;
      do { x = addDays(x, a === "next" ? 1 : -1); } while (isOffDay(x));
      state.dashDate = x;
    }
    renderDashboard();
  });
  $("#dashDate").onchange = ev => { if (ev.target.value) { state.dashDate = ev.target.value; renderDashboard(); } };
}

/* 대시보드: 팀 주요 일정 — 오늘부터 4주 안(진행 중 포함), 가까운 순 6건 */
function dashEvents() {
  const t = state.data.today, until = addDays(t, 27);
  const list = state.data.events.filter(e => e.end_date >= t && e.start_date <= until)
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id);
  const dday = e => e.start_date <= t ? `<span class="de-d now">진행 중</span>`
    : `<span class="de-d">D-${Math.round((parseIso(e.start_date) - parseIso(t)) / 864e5)}</span>`;
  const when = e => e.start_date === e.end_date ? fmtDate(e.start_date) : `${fmtDate(e.start_date)} ~ ${fmtDate(e.end_date)}`;
  return `<div class="card mt"><div class="card-h"><h2>다가오는 팀 일정</h2><span class="sub">앞으로 4주</span>
      <a class="right link" href="#events">팀 일정 →</a></div>
    ${list.length ? `<ul class="de-list">${list.slice(0, 6).map(e => `<li data-event="${e.id}" title="눌러서 수정">
        ${dday(e)}<span class="de-t"><b>${esc(e.title)}</b><small>${esc(when(e))}${e.note ? " · " + esc(e.note) : ""}</small></span></li>`).join("")}</ul>
      ${list.length > 6 ? `<div class="small muted" style="margin-top:6px">외 ${list.length - 6}건 — <a class="link" href="#events">팀 일정</a> 메뉴에서 볼 수 있습니다.</div>` : ""}`
      : `<div class="empty">앞으로 4주 안에 잡힌 팀 일정이 없습니다.</div>`}
  </div>`;
}

/* ------------------------------------------------------------ notices */
function renderNotices() {
  const list = [...state.data.notices].sort((a, b) => (b.important - a.important) || b.date.localeCompare(a.date)
    || String(b.created_at || "").localeCompare(String(a.created_at || "")));
  $("#page-notices").innerHTML = `
    <div class="toolbar"><span class="muted">총 ${list.length}건</span>
      <button class="btn-pri" style="margin-left:auto" id="btnNewNotice">+ 공지 작성</button></div>
    <div class="card">
      ${list.length ? list.map(n => `
        <div class="notice-item ${n.important ? "is-imp" : ""}">
          <div class="t">${n.important ? pill("imp", "중요") : ""} ${esc(n.title)}
            ${canEdit(n) ? `<span class="acts"><button class="btn-sm" data-edit="${esc(n.id)}">수정</button></span>` : ""}</div>
          <div class="m">${esc(n.date)}${n.author ? " · " + esc(n.author) : ""}</div>
          ${n.body ? `<div class="b">${esc(n.body)}</div>` : ""}
        </div>`).join("") : `<div class="empty">등록된 공지가 없습니다.</div>`}
    </div>`;
  $("#btnNewNotice").onclick = () => openNotice(null);
  $("#page-notices").querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openNotice(state.data.notices.find(n => n.id === b.dataset.edit)));
}
function openNotice(n) {
  openForm({
    title: n ? "공지 수정" : "공지 작성",
    data: n || { author: state.user.name, date: state.data.today },
    fields: [
      { name: "title", label: "제목", required: true },
      { name: "body", label: "내용", type: "textarea", rows: 7 },
      [{ name: "author", label: "작성자" }, { name: "date", label: "게시일", type: "date", required: true }],
      { name: "important", label: "중요 공지", type: "checkbox" },
    ],
    onSave: v => n ? must(sb.from("hr_notices").update(v).eq("id", n.id)) : must(sb.from("hr_notices").insert(v)),
    onDelete: n && (() => must(sb.from("hr_notices").delete().eq("id", n.id))),
  });
}

/* ------------------------------------------------------------ tasks (주간업무) */
function formatTask(text, q) {
  if (!text) return `<span class="muted small">내용 없음</span>`;
  const hl = s => {
    let h = esc(s);
    if (q) h = h.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[&<>"']/g, c => esc(c)), "gi"), m => `<mark>${m}</mark>`);
    return h;
  };
  return text.split("\n").map(raw => {
    const ln = raw.trim();
    if (!ln) return "";
    if (/^[-ㅇ○●]/.test(ln)) return `<div class="fx-l1">${hl(ln.replace(/^[-ㅇ○●]\s*/, ""))}</div>`;
    if (/^\*/.test(ln)) return `<div class="fx-l2">${hl(ln.replace(/^\*\s*/, ""))}</div>`;
    if (/^<.*>$/.test(ln)) return `<div class="fx-sub">${hl(ln.slice(1, -1))}</div>`;
    if (/^\[/.test(ln)) return `<div class="fx-mono">${hl(ln)}</div>`;
    return `<div class="fx-p">${hl(ln)}</div>`;
  }).join("");
}
function areaKey(a) { return a.replace(/\s*및.*$/, "").replace(/조사$/, "").trim(); }

/* 새 주차 기본값: 다음 월요일이 속한 주. 몇째 주인지는 그 주 목요일 기준(26년11월2주차). */
function nextMonday(from) {
  let x = from;
  while (parseIso(x).getDay() !== 1) x = addDays(x, 1);
  return x;
}
function weekName(monday) {
  const t = parseIso(addDays(monday, 3));
  return { y: t.getFullYear() % 100, m: t.getMonth() + 1, n: Math.ceil(t.getDate() / 7) };
}
const canEditWeek = w => !!state.user && (state.user.admin || (w.created_by || "").toLowerCase() === state.user.email);

function openNewWeek(kind) {
  const list = kind === "plan" ? state.data.weeks : state.data.personal;
  const prev = list[0];
  // 주간업무계획 초안은 지난 주 '최종'에서 이어받는다(그 주의 '계획' → 이번 주 '진행'). 최종 주차가 없으면 가장 최근 주차.
  const prevFinal = kind === "plan" ? list.find(w => w.status === "최종") || prev : prev;
  const srcOf = status => (kind === "plan" && status === "초안" ? prevFinal : prev);
  const mon = nextMonday(kind === "report" && prev?.end ? addDays(prev.end, 1) : state.data.today);
  const { y, m, n } = weekName(mon);
  const md = s => `${parseIso(s).getMonth() + 1}/${parseIso(s).getDate()}`;
  const data = kind === "plan"
    ? { title: `${y}년${m}월${n}주차`, status: "초안", copy: !!prev,
        progress_label: prevFinal ? prevFinal.plan_label.replace(/^계획/, "진행") : "진행",
        plan_label: `계획(${String(m).padStart(2, "0")}월 ${n}주차, ${md(mon)}~)` }
    : { title: `${m}월 ${n}주차`, start: mon, end: addDays(mon, 4), copy: !!prev };
  const copyLabel = kind === "plan"
    ? `내용 이어받기 — 초안은 지난 주 최종(‘${prevFinal?.title}’)의 ‘계획’을 이번 주 ‘진행’에 넣습니다`
      + (prev && prev !== prevFinal ? ` (최종은 ‘${prev.title}’에서 이어받음)` : "")
    : `‘${prev?.title}’ 내용 이어받기 — 완료·중단이 아닌 업무를 그대로 가져옵니다 (끄더라도 완료예정일이 새 주차 이후인 업무는 자동으로 들어갑니다)`;
  openForm({
    title: kind === "plan" ? "새 주차 만들기 · 주간업무계획" : "새 주차 만들기 · 개인별 업무",
    data,
    fields: [
      { name: "title", label: "주차 이름", required: true },
      ...(kind === "plan"
        ? [{ name: "status", label: "상태", type: "select", options: ["초안", "최종"] },
           [{ name: "progress_label", label: "왼쪽 열 제목" }, { name: "plan_label", label: "오른쪽 열 제목" }]]
        : [[{ name: "start", label: "시작일", type: "date", required: true }, { name: "end", label: "종료일", type: "date", required: true }]]),
      ...(prev ? [{ name: "copy", label: copyLabel, type: "checkbox" }] : []),
    ],
    onSave: async v => {
      await must(sb.rpc("hr_new_week", {
        p_kind: kind, p_title: v.title, p_status: v.status || "", p_progress_label: v.progress_label || "",
        p_plan_label: v.plan_label || "", p_start: nullIfEmpty(v.start), p_end: nullIfEmpty(v.end),
        p_copy_from: v.copy ? srcOf(v.status).sheet : null,
      }));
      if (kind === "plan") state.weekIdx = 0; else state.pWeek = 0;
    },
  });
}

function openWeekSettings(kind, w) {
  const empty = kind === "plan" ? !w.items.length : !w.tasks.length;
  openForm({
    title: `주차 설정 · ${w.title}`,
    data: w,
    fields: [
      { name: "title", label: "주차 이름", required: true },
      ...(kind === "plan"
        ? [{ name: "status", label: "상태", type: "select", options: ["초안", "최종"] },
           [{ name: "progress_label", label: "왼쪽 열 제목" }, { name: "plan_label", label: "오른쪽 열 제목" }]]
        : [[{ name: "start", label: "시작일", type: "date" }, { name: "end", label: "종료일", type: "date" }]]),
    ],
    onSave: v => must(sb.from("hr_weeks").update(kind === "plan"
      ? { title: v.title, status: v.status, progress_label: v.progress_label, plan_label: v.plan_label }
      : { title: v.title, start_date: nullIfEmpty(v.start), end_date: nullIfEmpty(v.end) }).eq("id", w.sheet)),
    // 팀주간업무는 업무가 든 주차도 지울 수 있다(지운 내용은 hr_deleted_weeks에 보관). 개인별 업무는 빈 주차만.
    onDelete: kind === "plan" ? () => deleteWeek(kind, w, true) : empty && (() => must(sb.from("hr_weeks").delete().eq("id", w.sheet))),
    deleteLabel: kind === "plan" ? (w.items.length ? `주차 삭제(업무영역 ${w.items.length}개 포함)` : "주차 삭제") : "빈 주차 삭제",
  });
}

// 주차 삭제(작성자·관리자): 업무영역까지 함께 지우고, 지운 내용은 DB에 따로 보관해 되살릴 수 있게 한다.
async function deleteWeek(kind, w, fromDialog) {
  const n = kind === "plan" ? w.items.length : w.tasks.length;
  const what = kind === "plan" ? "업무영역" : "업무";
  if (!fromDialog && !confirm(`‘${w.title}’ 주차를 삭제할까요?${n ? `\n안에 있는 ${what} ${n}개도 함께 지워집니다.` : ""}\n(지운 내용은 관리자가 되살릴 수 있게 보관됩니다)`)) return;
  try {
    await must(sb.rpc("hr_delete_week", { p_id: w.sheet }));
    if (kind === "plan") state.weekIdx = 0; else state.pWeek = 0;
    if (!fromDialog) await load();
  } catch (err) {
    if (fromDialog) throw err;
    alert(`주차를 삭제하지 못했습니다. (${err.message || err})`);
  }
}

function renderTasks() {
  const weeks = state.data.weeks;
  const el = $("#page-tasks");
  state.weekIdx = Math.max(0, Math.min(state.weekIdx, weeks.length - 1));
  if (!["week", "area"].includes(state.taskTab)) state.taskTab = "week";
  const q = state.taskQuery.trim();

  const tabs = `<div class="tabs">
    <button data-tab="week" class="${state.taskTab === "week" ? "active" : ""}">주차별 보기</button>
    <button data-tab="area" class="${state.taskTab === "area" ? "active" : ""}">업무영역별 추이</button></div>`;

  if (!weeks.length) {
    el.innerHTML = tabs + `<div class="card empty">아직 주차가 없습니다. <button class="btn-pri" id="btnNewWeek">+ 새 주차</button></div>`;
    el.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.taskTab = b.dataset.tab; renderTasks(); });
    $("#btnNewWeek").onclick = () => openNewWeek("plan");
    return;
  }

  let body = "";
  if (state.taskTab === "week") {
    const w = weeks[state.weekIdx];
    const items = w.items.filter(it => !q || [it.area, it.progress, it.plan, it.key, it.author].join("\n").toLowerCase().includes(q.toLowerCase()));
    const written = w.items.filter(it => it.author).length;
    const reviewed = w.items.filter(it => it.reviewed).length;
    // 팀장 검토는 '최종' 주차에서 관리자(팀장)가 업무영역별로 체크한다.
    const final = w.status === "최종", draft = w.status === "초안", lead = state.user.admin;
    const reviewMark = it => !final ? ""
      : lead ? `<label class="chk review-chk"><input type="checkbox" data-review="${it.wid}" ${it.reviewed ? "checked" : ""}> 팀장 검토</label>`
      : it.reviewed ? pill("s-최종", "팀장 검토 완료") : pill("s-완료", "검토 전");
    body = `
      <div class="toolbar">
        <button class="btn-sec" data-wk="1" ${state.weekIdx >= weeks.length - 1 ? "disabled" : ""}>${ICON.prev} 이전 주</button>
        <select id="weekSel">${weeks.map((x, i) => `<option value="${i}" ${i === state.weekIdx ? "selected" : ""}>${esc(x.title)}</option>`).join("")}</select>
        <button class="btn-sec" data-wk="-1" ${state.weekIdx === 0 ? "disabled" : ""}>다음 주 ${ICON.next}</button>
        ${w.status ? pill("s-" + w.status, w.status) : ""}
        ${canEditWeek(w) ? `<button class="btn-sm" id="btnWeekSet">주차 설정</button><button class="btn-sm danger" id="btnWeekDel">주차 삭제</button>` : ""}
        ${final && lead && reviewed < w.items.length ? `<button class="btn-sm" id="btnReviewAll">전체 검토 완료</button>` : ""}
        ${final || draft ? (() => {
          // 초안 주차는 언제든 내려받는다(파일 이름에 '초안'). 최종 주차는 팀장 검토가 모두 끝나야 눌린다
          const ready = draft ? w.items.length > 0 : w.items.length && reviewed === w.items.length;
          const tip = draft ? "초안을 한글(HWPX) 양식으로 내려받기 (팀장 검토 전)"
            : ready ? "한글(HWPX) 양식 그대로 내려받기" : `팀장 검토가 모두 끝나면 내려받을 수 있습니다 (${reviewed}/${w.items.length})`;
          return `<button class="btn-sm btn-hwp" id="btnHwpPlan" title="${tip}" ${ready ? "" : "disabled"}>주간업무계획(한글)</button>
            <button class="btn-sm btn-hwp key" id="btnHwpKey" title="${tip}" ${ready ? "" : "disabled"}>핵심업무계획(한글)</button>
            ${ready || draft ? "" : `<span class="small muted">팀장 검토 ${reviewed}/${w.items.length} 완료 후 다운로드</span>`}`;
        })() : ""}
        <input id="taskQ" placeholder="검색 (업무·키워드·작성자)" value="${esc(state.taskQuery)}" style="margin-left:auto;min-width:220px">
        <button class="btn-sec" id="btnNewWeek">+ 새 주차</button>
        <button class="btn-pri" id="btnNewWeekly">+ 업무 추가</button>
      </div>
      <div class="stats" style="margin-bottom:16px">
        <div class="card stat"><div><div class="num">${w.items.length}</div><div class="lbl">업무영역</div></div></div>
        <div class="card stat"><div><div class="num">${written}/${w.items.length}</div><div class="lbl">작성 완료</div></div></div>
        <div class="card stat"><div><div class="num">${final ? `${reviewed}/${w.items.length}` : "-"}</div><div class="lbl">팀장 검토${final ? "" : " (최종 후)"}</div></div></div>
        <div class="card stat"><div><div class="num">${w.items.filter(i => i.key).length}</div><div class="lbl">핵심업무 지정</div></div></div>
      </div>
      ${items.length ? items.map(it => `
        <div class="card task-card area-card ${areaCls(it.area)}">
          <div class="task-head">
            <h3>${esc(it.area)}</h3>
            ${reviewMark(it)}
            <span class="who">${it.author ? `작성 ${esc(it.author)}${it.written ? " · " + esc(it.written) : ""}` : "미작성"}</span>
            <button class="btn-sm" data-wedit="${it.wid}">수정</button>
          </div>
          <div class="task-cols">
            <div class="task-col"><h4>${esc(w.progress_label)}</h4><div class="txt">${formatTask(it.progress, q)}</div></div>
            <div class="task-col"><h4>${esc(w.plan_label)}</h4><div class="txt">${formatTask(it.plan, q)}</div></div>
          </div>
          ${isReviewArea(it.area) && it.stats ? statsTable(it.stats) : ""}
          ${it.key ? `<div class="keybox"><b>핵심 업무 계획</b>${formatTask(it.key, q)}</div>` : ""}
        </div>`).join("") : `<div class="card empty">검색 결과가 없습니다.</div>`}`;
  } else {
    const areas = [...new Set(weeks.flatMap(w => w.items.map(i => areaKey(i.area))))];
    if (!areas.includes(state.taskArea)) state.taskArea = areas[0] || "";
    const rows = weeks.map(w => ({ w, it: w.items.find(i => areaKey(i.area) === state.taskArea) })).filter(x => x.it);
    body = `
      <div class="toolbar">
        <select id="areaSel">${areas.map(a => `<option ${a === state.taskArea ? "selected" : ""}>${esc(a)}</option>`).join("")}</select>
        <span class="muted small">${rows.length}개 주차 · 각 주차의 ‘계획’ 기준</span>
        <input id="taskQ" placeholder="검색" value="${esc(state.taskQuery)}" style="margin-left:auto;min-width:220px">
      </div>
      <div class="card"><div class="timeline">
        ${rows.filter(({ it }) => !q || (it.plan + it.progress).toLowerCase().includes(q.toLowerCase())).map(({ w, it }) => `
          <div class="tl-item ${areaCls(it.area)}">
            <div class="tl-h">${esc(w.plan_label)} ${w.status ? pill("s-" + w.status, w.status) : ""}
              <span class="muted small">${esc(it.author || "")}</span></div>
            <div class="txt">${formatTask(it.plan, q)}</div>
          </div>`).join("")}
      </div></div>`;
  }
  el.innerHTML = tabs + body;

  el.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.taskTab = b.dataset.tab; renderTasks(); });
  el.querySelectorAll("[data-wk]").forEach(b => b.onclick = () => { state.weekIdx += Number(b.dataset.wk); renderTasks(); });
  const ws = $("#weekSel"); if (ws) ws.onchange = () => { state.weekIdx = Number(ws.value); renderTasks(); };
  const nw = $("#btnNewWeekly"); if (nw) nw.onclick = () => openWeekly(weeks[state.weekIdx], null);
  const nk = $("#btnNewWeek"); if (nk) nk.onclick = () => openNewWeek("plan");
  const wsb = $("#btnWeekSet"); if (wsb) wsb.onclick = () => openWeekSettings("plan", weeks[state.weekIdx]);
  const wdb = $("#btnWeekDel"); if (wdb) wdb.onclick = () => deleteWeek("plan", weeks[state.weekIdx]);
  const setReviewed = async (ids, on, ctl) => {
    ctl.disabled = true;
    try {
      await must(sb.from("hr_weekly").update({ reviewed: on }).in("id", ids));
      await load();
    } catch (err) { alert(err.message || err); ctl.disabled = false; }
  };
  el.querySelectorAll("[data-review]").forEach(c => c.onchange = () => setReviewed([Number(c.dataset.review)], c.checked, c));
  const hp = $("#btnHwpPlan"); if (hp) hp.onclick = () => downloadHwpx(buildPlanHwpx, weeks[state.weekIdx], hp);
  const hk = $("#btnHwpKey"); if (hk) hk.onclick = () => downloadHwpx(buildKeyHwpx, weeks[state.weekIdx], hk);
  const ra = $("#btnReviewAll");
  if (ra) ra.onclick = () => {
    const w = weeks[state.weekIdx];
    if (confirm(`${w.title}의 업무영역 ${w.items.length}개를 모두 팀장 검토 완료로 표시할까요?`))
      setReviewed(w.items.map(i => i.wid), true, ra);
  };
  el.querySelectorAll("[data-wedit]").forEach(b => b.onclick = () => {
    const w = weeks[state.weekIdx];
    openWeekly(w, w.items.find(i => i.wid === Number(b.dataset.wedit)));
  });
  const as = $("#areaSel"); if (as) as.onchange = () => { state.taskArea = as.value; renderTasks(); };
  const tq = $("#taskQ");
  tq.oninput = () => {
    state.taskQuery = tq.value;
    const pos = tq.selectionStart;
    renderTasks();
    const n = $("#taskQ"); n.focus(); n.setSelectionRange(pos, pos);
  };
}

// '사전협의' 업무영역에는 <사전협의 진행현황> 표(광역지자체) 숫자를 주차별로 직접 입력한다. 합계는 계산.
const REVIEW_STATS = [["wait", "접수대기"], ["reject", "반려"], ["kosi", "중기연 검토"], ["office", "지방청 검토"], ["done", "협의완료"]];
const isReviewArea = a => /사전협의/.test(a || "");
const statsTotal = s => REVIEW_STATS.reduce((n, [k]) => n + (Number(s?.[k]) || 0), 0);
function statsTable(s) {
  return `<div class="table-wrap mt"><table class="stats-table">
    <thead><tr><th>구분</th>${REVIEW_STATS.map(([, l]) => `<th class="num">${l}</th>`).join("")}<th class="num">합계(누적)</th></tr></thead>
    <tbody><tr><td>광역지자체</td>${REVIEW_STATS.map(([k]) => `<td class="num">${s[k] ?? "-"}</td>`).join("")}<td class="num"><b>${statsTotal(s)}</b></td></tr></tbody>
  </table></div>`;
}

/* ------------------------------------------------------------ 주간업무 한글(HWPX) 내려받기 */
// static/templates/*.hwpx는 tools/make_hwpx_templates.py가 실제 양식에서 내용만 비워 만든 견본이다.
// 견본 문단(빈 줄·{{L1}}·{{L2}})을 복제해 채우므로 글꼴·문단 모양·표 서식은 양식 그대로 유지된다.
const HP_NS = "http://www.hancom.co.kr/hwpml/2011/paragraph";
const HH_NS = "http://www.hancom.co.kr/hwpml/2011/head";
const AREA_HWP = { "만족도조사": "정책만족도", "현황조사": "현황조사 및 현행화" };  // 웹 업무영역 → 보고서 표기

const hxAll = (el, name) => [...el.getElementsByTagNameNS(HP_NS, name)];
const hxKids = (el, name) => [...el.children].filter(c => c.namespaceURI === HP_NS && c.localName === name);
function hxUp(el, name) {
  while (el && !(el.namespaceURI === HP_NS && el.localName === name)) el = el.parentNode;
  return el;
}
function hxReplace(root, marker, value) {
  hxAll(root, "t").filter(t => t.textContent.includes(marker)).forEach(t => {
    t.textContent = t.textContent.replace(marker, value);
    hxKids(hxUp(t, "p"), "linesegarray").forEach(x => x.remove());  // 줄 배치는 한글이 다시 계산한다
  });
}
// 검정 글자 모양 id → 같은 모양의 파란 글자 id (양식에서 '지난주와 달라진 계획'을 파랗게 쓴다)
function blueStyles(headerDoc) {
  const key = el => { const c = el.cloneNode(true); c.removeAttribute("id"); c.removeAttribute("textColor"); return new XMLSerializer().serializeToString(c); };
  const blue = {}, byKey = {};
  const all = [...headerDoc.getElementsByTagNameNS(HH_NS, "charPr")];
  all.filter(c => (c.getAttribute("textColor") || "").toUpperCase() === "#0000FF").forEach(c => (byKey[key(c)] ||= c.getAttribute("id")));
  all.forEach(c => { const b = byKey[key(c)]; if (b) blue[c.getAttribute("id")] = b; });
  return blue;
}
// 웹 입력 줄 → 보고서 문단: '- ' 항목(앞에 빈 줄)과 ' * ' 세부항목. 진행현황 줄은 표로 따로 넣는다.
function hwpLines(text) {
  const out = [];
  String(text || "").replace(/`/g, "’").split("\n").forEach(raw => {
    const s = raw.replace(/\s+$/, ""), t = s.trim();
    if (!t || /^<.*진행현황.*>$/.test(t) || /^\[(구분|광역지자체)\]/.test(t)) return;
    if (/^[-ㅇ○●]/.test(t) && !/^\s/.test(s)) out.push({ l1: true, text: "- " + t.replace(/^[-ㅇ○●]\s*/, "") });
    else if (/^[*\-]/.test(t)) out.push({ l1: false, text: ` ${t[0]} ` + t.replace(/^[*\-]\s*/, "") });
    else out.push({ l1: false, text: " " + t });
  });
  return out;
}
function statsFromText(text) {
  const m = String(text || "").match(/\[광역지자체\]\s*([\d\s/]+)/);
  if (!m) return null;
  const n = m[1].split("/").map(x => Number(x.trim()));
  return Object.fromEntries(REVIEW_STATS.map(([k], i) => [k, Number.isFinite(n[i]) ? n[i] : null]));
}
// 계획 줄에서 진행 칸의 가장 비슷한 줄에 없는 낱말만 파랗게 표시한다(양식 원본의 표기 방식).
// 반환: [[글자, 파랑여부], ...] 같은 색끼리 묶은 조각
function diffSegments(text, others) {
  const tok = s => s.split(/(?<=\s)(?=\S)/);  // 낱말 + 뒤 공백
  const norm = t => t.trim().replace(/[‘’'`]/g, "'");
  const a = tok(text);
  let best = null, bestN = 0;
  others.forEach(o => {
    const b = tok(o), dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = norm(a[i]) === norm(b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    if (dp[0][0] > bestN) { bestN = dp[0][0]; best = { b, dp }; }
  });
  const isWord = t => !!t.trim() && !/^[-*]$/.test(t.trim());
  const same = new Array(a.length).fill(false);
  if (best) {
    for (let i = 0, j = 0; i < a.length && j < best.b.length;) {
      if (norm(a[i]) === norm(best.b[j])) { same[i] = true; i++; j++; }
      else if (best.dp[i + 1][j] >= best.dp[i][j + 1]) i++; else j++;
    }
  }
  // 표시(-, *)를 뺀 낱말이 절반도 안 겹치면 완전히 새 줄로 보고 표시만 검정으로 둔다
  const words = a.filter(isWord).length, matched = a.filter((t, i) => same[i] && isWord(t)).length;
  if (matched < Math.max(1, words / 2)) a.forEach((t, i) => (same[i] = !isWord(t)));
  const segs = [];
  a.forEach((t, i) => {
    const b = !same[i] && !!t.trim();
    if (segs.length && segs[segs.length - 1][1] === b) segs[segs.length - 1][0] += t; else segs.push([t, b]);
  });
  return segs;
}
function fillHwpCell(tc, lines, blue, compare) {
  const sub = hxKids(tc, "subList")[0];
  const [spacer, l1, l2, anchor] = hxKids(sub, "p");
  [spacer, l1, l2].forEach(p => p.remove());
  lines.forEach(ln => {
    if (ln.l1) sub.insertBefore(spacer.cloneNode(true), anchor || null);
    const p = (ln.l1 ? l1 : l2).cloneNode(true);
    hxReplace(p, ln.l1 ? "{{L1}}" : "{{L2}}", ln.text);
    if (compare) {
      const run = hxAll(p, "run").find(r => hxKids(r, "t").length);
      const black = run.getAttribute("charPrIDRef");
      if (blue[black]) {
        const segs = diffSegments(ln.text, compare);
        segs.forEach(([txt, isBlue], i) => {
          const r = i ? run.cloneNode(true) : run;
          hxKids(r, "t")[0].textContent = txt;
          r.setAttribute("charPrIDRef", isBlue ? blue[black] : black);
          if (i) p.insertBefore(r, segs[i - 1].el.nextSibling);
          segs[i].el = r;
        });
      }
    }
    sub.insertBefore(p, anchor || null);
  });
  if (anchor && lines.length) sub.insertBefore(spacer.cloneNode(true), anchor);  // 진행현황 앞 빈 줄
  // 빈 칸(초안에서 아직 안 쓴 계획 등)도 문단이 하나는 있어야 한다. 문단 없는 칸은 한글이 파일을 열지 못한다.
  if (!hxKids(sub, "p").length) sub.appendChild(spacer.cloneNode(true));
}
function hwpWeekInfo(w) {
  const m = w.title.match(/(\d{2})년\s*(\d{1,2})월\s*([\d·,]+)주차/) || [];
  const year = m[1] ? 2000 + Number(m[1]) : Number(state.data.today.slice(0, 4));
  const label = m[2] ? `${Number(m[2])}월 ${m[3]}주차` : w.title;
  const d = w.plan_label.match(/(\d{1,2})\/(\d{1,2})/);
  let range = "";
  if (d) {
    const start = `${year}-${String(d[1]).padStart(2, "0")}-${String(d[2]).padStart(2, "0")}`, end = addDays(start, 4);
    const f = s => `${Number(s.slice(5, 7))}.${Number(s.slice(8))}`;
    range = `(${f(start)}~${f(end)})`;
  }
  return { year, label, range };
}
const hwpLabel = l => l.replace(/^진행/, "계획").replace(/\s*,[^)]*\)/, ")");
async function loadZip() {
  if (!window.JSZip) await new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
    s.onload = ok; s.onerror = () => fail(new Error("압축 라이브러리를 불러오지 못했습니다"));
    document.head.appendChild(s);
  });
  return window.JSZip;
}
async function openHwpx(name) {
  const JSZip = await loadZip();
  const res = await fetch(`templates/${name}.hwpx`, { cache: "no-cache" });
  if (!res.ok) throw new Error("한글 양식 파일을 찾지 못했습니다");
  const zip = await JSZip.loadAsync(await res.arrayBuffer());
  const parse = async path => new DOMParser().parseFromString(await zip.file(path).async("string"), "application/xml");
  return { zip, sec: await parse("Contents/section0.xml"), head: await parse("Contents/header.xml") };
}
async function packHwpx({ zip, sec }) {
  zip.file("Contents/section0.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>' + new XMLSerializer().serializeToString(sec.documentElement));
  zip.file("mimetype", "application/hwp+zip", { compression: "STORE" });  // 맨 앞·무압축 유지
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/hwp+zip" });
}

async function buildPlanHwpx(w) {
  const doc = await openHwpx("weekly_plan");
  const { sec } = doc, blue = blueStyles(doc.head), info = hwpWeekInfo(w);
  const main = hxAll(sec, "tbl").find(t => t.getAttribute("colCnt") === "3");
  const [, , normal, review] = hxKids(main, "tr");
  normal.remove(); review.remove();
  w.items.forEach((it, i) => {
    const isRv = isReviewArea(it.area);
    const tr = (isRv ? review : normal).cloneNode(true);
    const [c0, c1, c2] = hxKids(tr, "tc");
    [c0, c1, c2].forEach(tc => hxKids(tc, "cellAddr")[0].setAttribute("rowAddr", String(2 + i)));
    hxReplace(c0, "{{AREA}}", AREA_HWP[it.area] || it.area);
    const prog = hwpLines(it.progress), plan = hwpLines(it.plan);
    fillHwpCell(c1, prog, blue, null);
    fillHwpCell(c2, plan, blue, prog.map(l => l.text));
    if (isRv) {
      const s = it.stats && REVIEW_STATS.some(([k]) => it.stats[k] != null) ? it.stats : statsFromText(it.progress);
      const sub = hxKids(c1, "subList")[0], rest = hxKids(sub, "p").slice(-3);  // 빈 줄, '<사전협의 진행현황>', 표 문단
      if (s) {
        REVIEW_STATS.forEach(([k]) => hxReplace(c1, `{{${k}}}`, s[k] == null ? "-" : String(s[k])));
        hxReplace(c1, "{{total}}", String(statsTotal(s)));
      } else rest.forEach(p => p.remove());
    }
    main.appendChild(tr);
  });
  main.setAttribute("rowCnt", String(2 + w.items.length));
  hxReplace(sec, "{{PROG_LABEL}}", hwpLabel(w.progress_label));
  hxReplace(sec, "{{PLAN_LABEL}}", hwpLabel(w.plan_label));
  hxReplace(sec, "{{HEADING}}", `${info.year}년 ${info.label}${info.range}`);
  return { blob: await packHwpx(doc), name: `주간업무계획 ${info.label}_평가팀` };
}

async function buildKeyHwpx(w) {
  const doc = await openHwpx("weekly_key");
  const { sec } = doc, info = hwpWeekInfo(w);
  const lines = w.items.flatMap(it => String(it.key || "").replace(/`/g, "’").split("\n"))
    .map(s => s.trim().replace(/^[-ㅇ○●*]\s*/, "")).filter(Boolean);
  const t = hxAll(sec, "t").find(x => x.textContent.includes("{{KEY}}"));
  const sub = hxUp(t, "subList");
  const [item, spacer] = hxKids(sub, "p");
  item.remove(); spacer.remove();
  lines.forEach((ln, i) => {
    if (i) sub.appendChild(spacer.cloneNode(true));
    const p = item.cloneNode(true);
    hxReplace(p, "{{KEY}}", ln);
    sub.appendChild(p);
  });
  if (!lines.length) sub.appendChild(spacer);
  hxReplace(sec, "{{TITLE}}", `${info.year}년 ${info.label} 중소벤처기업연구원 부서별 핵심 업무 계획`);
  return { blob: await packHwpx(doc), name: `주간핵심업무계획 ${info.label}_평가팀` };
}

/* 회의록 → 한글(HWPX). 견본 static/templates/minutes.hwpx(tools/make_minutes_template.py)의 {{BODY}} 자리에
   제목·정보 표·안건·회의 내용·결정 사항·후속 조치 표·첨부를 채운다. 번호는 견본 header.xml에 덧붙인 모양 번호. */
const HX_MIN = { cTitle: 34, cHead: 35, cBody: 36, cBodyB: 37, cCell: 38, cCellB: 39, cSmall: 40,
  pCenter: 37, pHead: 38, pLv: [39, 40, 41, 42], pCellL: 43, pCellC: 44, pBase: 45, bLine: 3, bHead: 13 };
const HX_W = 48000;  // 표 너비(A4 세로 본문 폭 170mm = 48190 안쪽)
const hxCols = ws => { const t = ws.reduce((a, b) => a + b, 0); const r = ws.map(w => Math.round(w * HX_W / t)); r[r.length - 1] += HX_W - r.reduce((a, b) => a + b, 0); return r; };
const xq = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const hxP = (pPr, runs) => `<hp:p id="2147483648" paraPrIDRef="${pPr}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${
  (runs.length ? runs : [[HX_MIN.cBody, ""]]).map(([c, t]) => t === "" ? `<hp:run charPrIDRef="${c}"/>` : `<hp:run charPrIDRef="${c}"><hp:t>${xq(t)}</hp:t></hp:run>`).join("")}</hp:p>`;
// 표: rows = [[{text, w(열 수), head, center}], ...], widths = 열 너비 배열(합 HX_W)
function hxTable(widths, rows) {
  const H = 1700, m = `<hp:cellMargin left="510" right="510" top="200" bottom="200" />`;
  const trs = rows.map((cells, r) => {
    let col = 0;
    return `<hp:tr>${cells.map(c => {
      const span = c.w || 1, w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
      const lines = String(c.text ?? "").split("\n");
      const tc = `<hp:tc name="" header="${c.head ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${c.head ? HX_MIN.bHead : HX_MIN.bLine}">`
        + `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">`
        + lines.map(t => hxP(c.head || c.center ? HX_MIN.pCellC : HX_MIN.pCellL, [[c.head ? HX_MIN.cCellB : HX_MIN.cCell, t]])).join("")
        + `</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${r}" /><hp:cellSpan colSpan="${span}" rowSpan="1" />`
        + `<hp:cellSz width="${w}" height="${H}" />${m}</hp:tc>`;
      col += span;
      return tc;
    }).join("")}</hp:tr>`;
  }).join("");
  const tbl = `<hp:tbl id="${1000000000 + Math.floor(Math.random() * 9e8)}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${HX_MIN.bLine}" noAdjust="0">`
    + `<hp:sz width="${HX_W}" widthRelTo="ABSOLUTE" height="${H * rows.length}" heightRelTo="ABSOLUTE" protect="0" />`
    + `<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0" />`
    + `<hp:outMargin left="0" right="0" top="0" bottom="0" /><hp:inMargin left="510" right="510" top="141" bottom="141" />${trs}</hp:tbl>`;
  return `<hp:p id="2147483648" paraPrIDRef="${HX_MIN.pCellL}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${HX_MIN.cBody}">${tbl}<hp:t/></hp:run></hp:p>`;
}
// 개조식 글 → 문단(기호는 그대로, 단계별 내어쓰기). 빈 줄은 건너뛴다.
function hxMinLines(text) {
  return String(text || "").split("\n").map(x => x.trim()).filter(Boolean).map(ln => {
    const hit = MIN_LEVELS.find(([re]) => re.test(ln));
    if (!hit) return hxP(HX_MIN.pBase, [[HX_MIN.cBody, ln]]);
    const lv = hit[1], rest = ln.slice(1).replace(/^\s+/, "");
    return hxP(HX_MIN.pLv[lv], [[lv === 0 ? HX_MIN.cBodyB : HX_MIN.cBody, `${ln[0]} ${rest}`]]);
  }).join("");
}
const dotDate = s => { const d = parseIso(s); return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.(${DOW[d.getDay()]})`; };
async function buildMinutesHwpx(r) {
  const doc = await openHwpx("minutes");
  const { sec } = doc;
  const head = t => ({ text: t, head: true });
  const info = [
    [head("회의일"), { text: dotDate(r.meet_date) }, head("구분"), { text: r.kind }],
    [head("장소"), { text: r.place || "-", w: 3 }],
    [head("참석자"), { text: splitNames(r.attendees).join(", ") || "-", w: 3 }],
    ...(r.guests ? [[head("외부 참석"), { text: r.guests, w: 3 }]] : []),
    [head("작성자"), { text: r.author || "-" }, head("작성일"), { text: dotDate((r.updated_at || r.meet_date || state.data.today).slice(0, 10)) }],
  ];
  const parts = [hxP(HX_MIN.pCenter, [[HX_MIN.cTitle, r.title]]), hxTable(hxCols([8800, 16600, 8800, 16600]), info)];
  let n = 0;
  const section = (title, xml) => { if (xml) parts.push(hxP(HX_MIN.pHead, [[HX_MIN.cHead, `${++n}. ${title}`]]), xml); };
  section("안건", hxMinLines(r.agenda));
  section("회의 내용", hxMinLines(r.body));
  section("결정 사항", hxMinLines(r.decisions));
  const acts = r.action_items || [];
  section("후속 조치", (acts.length ? hxTable(hxCols([4200, 25000, 10400, 7400, 4000]), [
      [head("연번"), head("조치 사항"), head("담당"), head("기한"), head("상태")],
      ...acts.map((a, i) => [{ text: String(i + 1), center: true }, { text: a.task || "" }, { text: a.who || "", center: true },
        { text: isIsoDate(a.due) ? dotDate(a.due) : a.due || "", center: true }, { text: a.status || "진행", center: true }])]) : "")
    + hxMinLines(r.actions));
  section("첨부", (r.files || []).map(f => hxP(HX_MIN.pLv[2], [[HX_MIN.cBody, `- ${f.name}`]])).join("")
    + (safeUrl(r.link) ? hxP(HX_MIN.pLv[2], [[HX_MIN.cBody, `- 관련 자료: ${r.link}`]]) : ""));

  const t = hxAll(sec, "t").find(x => x.textContent.includes("{{BODY}}"));
  const anchor = hxUp(t, "p");
  const frag = new DOMParser().parseFromString(`<x xmlns:hp="${HP_NS}">${parts.join("")}</x>`, "application/xml");
  if (frag.getElementsByTagName("parsererror").length) throw new Error("회의록 내용을 한글 문서로 바꾸지 못했습니다");
  [...frag.documentElement.childNodes].forEach(nd => anchor.parentNode.insertBefore(sec.importNode(nd, true), anchor));
  anchor.remove();
  const safe = r.title.replace(/[\\/:*?"<>|]/g, "").slice(0, 60);
  return { blob: await packHwpx(doc), name: `${r.meet_date.replace(/-/g, "").slice(2)}_회의록_${safe}` };
}
async function downloadMinutesHwpx(r, btn) {
  btn.disabled = true;
  try {
    const { blob, name } = await buildMinutesHwpx(r);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.hwpx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (err) { alert(`한글 파일을 만들지 못했습니다. (${err.message || err})`); }
  btn.disabled = false;
}

async function downloadHwpx(build, w, btn) {
  btn.disabled = true;
  try {
    const { blob, name } = await build(w);
    const t = state.data.today.replace(/-/g, "").slice(2);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `#${t}_${name}${w.status === "초안" ? "_초안" : ""}.hwpx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (err) { alert(`한글 파일을 만들지 못했습니다. (${err.message || err})`); }
  btn.disabled = false;
}

// 주간업무계획은 팀 공동 문서라 팀원 누구나 고칠 수 있다. 삭제는 작성자·관리자, 팀장 검토 표시는 관리자만.
function openWeekly(w, it) {
  const members = state.data.members.map(m => m.name);
  // 작성자는 여러 명 가능: "정윤정, 박해연"처럼 쉼표로 이어 한 칸에 저장한다
  const authors = [...new Set([...members, ...splitNames(it?.author)])];
  const withStats = isReviewArea(it?.area);
  const sf = REVIEW_STATS.map(([k, l]) => ({ name: "st_" + k, label: l, type: "number" }));
  openForm({
    title: `${it ? "업무 수정" : "업무 추가"} · ${w.title}`,
    data: it ? { ...it, ...Object.fromEntries(REVIEW_STATS.map(([k]) => ["st_" + k, it.stats?.[k] ?? ""])) } : { author: state.user.name },
    fields: [
      { name: "area", label: "업무영역", required: true, list: [...new Set(w.items.map(i => i.area))] },
      { name: "progress", label: w.progress_label, type: "textarea", rows: 6, help: "줄 앞에 - 또는 ○를 쓰면 항목, *는 세부항목으로 표시됩니다." },
      { name: "plan", label: w.plan_label, type: "textarea", rows: 6 },
      { name: "key", label: "핵심 업무 계획 (선택)", type: "textarea", rows: 2 },
      ...(withStats ? [{ type: "note", help: "<사전협의 진행현황> 광역지자체 건수 (합계는 자동 계산)" }, [sf[0], sf[1]], [sf[2], sf[3]], sf[4]] : []),
      { name: "author", label: "작성자 (여러 명 선택 가능)", type: "checks", options: authors },
      ...(state.user.admin && w.status === "최종" ? [{ name: "reviewed", label: "팀장 검토 완료", type: "checkbox" }] : []),
    ],
    onSave: async v => {
      const row = { area: v.area, progress: v.progress, plan: v.plan, key: v.key, author: v.author,
        written: state.data.today.slice(5).replace("-", "/") };
      if ("reviewed" in v) row.reviewed = v.reviewed;
      if (withStats) row.stats = Object.fromEntries(REVIEW_STATS.map(([k]) => [k, v["st_" + k] === "" ? null : Number(v["st_" + k])]));
      const save = r => it ? must(sb.from("hr_weekly").update(r).eq("id", it.wid))
        : must(sb.from("hr_weekly").insert({ ...r, sheet: w.sheet }));
      try {
        await save(row);
      } catch (err) {
        // 진행현황 칸(hr_weekly.stats)이 아직 DB에 없으면 나머지만 저장한다(supabase/2026-11-04_weekly_stats.sql)
        if (!("stats" in row) || !/stats/.test(err.message)) throw err;
        delete row.stats;
        await save(row);
        alert("업무 내용은 저장했지만, 진행현황 숫자 칸이 아직 DB에 없어 숫자는 저장하지 못했습니다. 관리자에게 알려 주세요.");
      }
    },
    onDelete: it && canEdit(it) && (() => must(sb.from("hr_weekly").delete().eq("id", it.wid))),
  });
}

/* ------------------------------------------------------------ 개인별 업무 (주간업무보고) */
const P_STATUS = ["진행 중", "시작 전", "완료", "중단"];
const P_STATUS_CLS = { "진행 중": "ps-run", "시작 전": "ps-wait", "완료": "ps-done", "중단": "ps-stop" };

// 엑셀에서 가져온 빈 양식 시트는 숨기고, 웹에서 만든 주차는 비어 있어도 보인다.
function pWeeks() { return state.data.personal.filter(w => w.tasks.length || w.created_by); }
function isOverdue(t) { return t.due && t.due < state.data.today && !["완료", "중단"].includes(t.status); }
function ownerOrder(names) {
  const order = state.data.members.map(m => m.name);
  const rank = n => (order.indexOf(n) + 1) || 999;
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
function weekLabel(w) {
  return w.start ? `${w.title} (${fmtDate(w.start, false)}~${fmtDate(w.end, false)})` : w.title;
}

function renderPersonal() {
  const el = $("#page-personal");
  el.innerHTML = personalView();
  bindPersonal(el);
}

function personalView() {
  const weeks = pWeeks();
  if (!weeks.length) return `<div class="card empty">아직 주차가 없습니다. <button class="btn-pri" id="btnNewPWeek">+ 새 주차</button></div>`;
  const allWeeks = state.pWeek === "all";
  if (!allWeeks) state.pWeek = Math.min(state.pWeek, weeks.length - 1);
  const scope = allWeeks ? weeks : [weeks[state.pWeek]];
  const q = state.taskQuery.trim().toLowerCase();

  const inScope = scope.flatMap(w => w.tasks.map(t => ({ ...t, week: w })));
  const owners = ownerOrder(new Set(inScope.map(t => t.owner)));
  if (state.pOwner && !owners.includes(state.pOwner)) state.pOwner = "";
  const list = inScope.filter(t =>
    (!state.pOwner || t.owner === state.pOwner) &&
    (!state.pStatus || t.status === state.pStatus) &&
    (!q || [t.owner, t.name, t.content, t.result, t.memo].join("\n").toLowerCase().includes(q)));
  const base = inScope.filter(t => !state.pOwner || t.owner === state.pOwner);
  const cnt = s => base.filter(t => t.status === s).length;

  const hl = s => {
    let h = esc(s);
    if (q) h = h.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), m => `<mark>${m}</mark>`);
    return h.replace(/\n/g, "<br>");
  };
  const stars = n => `<span class="stars" title="우선순위 ${n}">${"★".repeat(n)}<span class="off">${"★".repeat(Math.max(0, 4 - n))}</span></span>`;
  const table = (tasks, showOwner, showWeek) => `
    <div class="table-wrap"><table class="ptable">
      <thead><tr>${showWeek ? "<th>주차</th>" : ""}${showOwner ? "<th>담당</th>" : ""}<th>우선</th><th style="width:38%">업무</th><th>상태</th><th>시작 ~ 완료예정</th><th>완료일</th><th>결과/메모</th></tr></thead>
      <tbody>${tasks.map(t => `<tr>
        ${showWeek ? `<td class="small nowrap">${esc(t.week.title)}</td>` : ""}
        ${showOwner ? `<td>${who(t.owner)}</td>` : ""}
        <td>${stars(t.priority)}</td>
        <td><div class="pt-name">${t.hidden ? `<span class="pill t-기타 lock" title="팀장과 담당자만 볼 수 있습니다">팀장만 보기</span> ` : ""}${hl(t.name || "(업무명 없음)")}${canEdit(t) ? ` <button class="btn-sm" data-tedit="${t.wid}">수정</button>` : ""}</div>${t.content ? `<div class="pt-desc">${hl(t.content)}</div>` : ""}</td>
        <td class="nowrap">${pill(P_STATUS_CLS[t.status] || "t-기타", t.status)}${isOverdue(t) ? " " + pill("imp", "기한초과") : ""}</td>
        <td class="small nowrap">${t.start || t.due ? `${t.start ? fmtDate(t.start) : ""} ~ ${t.due ? fmtDate(t.due) : ""}` : "-"}</td>
        <td class="small nowrap">${t.done ? fmtDate(t.done) : "-"}</td>
        <td class="small">${hl(t.result)}${t.result && t.memo ? "<br>" : ""}${t.memo ? `<span class="muted">${hl(t.memo)}</span>` : ""}${taskFilesCell(t)}</td>
      </tr>`).join("")}</tbody>
    </table></div>`;

  let main;
  if (!list.length) main = `<div class="card empty">조건에 맞는 업무가 없습니다.</div>`;
  else if (state.pOwner && allWeeks) {
    main = weeks.map(w => {
      const ts = list.filter(t => t.week === w || t.week.sheet === w.sheet);
      return ts.length ? `<div class="card task-card"><div class="card-h"><h2>${esc(weekLabel(w))}</h2><span class="sub">${ts.length}건</span></div>${table(ts, false, false)}</div>` : "";
    }).join("");
  } else if (state.pOwner) {
    main = `<div class="card">${table(list, false, false)}</div>`;
  } else {
    main = ownerOrder(new Set(list.map(t => t.owner))).map(o => {
      const ts = list.filter(t => t.owner === o);
      const m = state.data.members.find(x => x.name === o);
      const done = ts.filter(t => t.status === "완료").length;
      return `<div class="card task-card">
        <div class="card-h owner-h">${avatar(o, "lg")}<div><h2>${esc(o)}</h2><span class="sub">${esc(m?.position || "")}</span></div>
          <div class="right owner-prog"><span class="small muted">${ts.length}건 · 진행 ${ts.filter(t => t.status === "진행 중").length} · 완료 ${done}</span>
            <div class="bar" title="완료 ${done}/${ts.length}"><i class="u" style="width:${Math.round(done / ts.length * 100)}%"></i></div></div></div>
        ${table(ts, false, allWeeks)}</div>`;
    }).join("");
  }

  return `
    <div class="toolbar">
      <button class="btn-sec" data-pw="1" ${allWeeks || state.pWeek >= weeks.length - 1 ? "disabled" : ""}>${ICON.prev} 이전 주</button>
      <select id="pWeekSel">
        ${weeks.map((w, i) => `<option value="${i}" ${!allWeeks && i === state.pWeek ? "selected" : ""}>${esc(weekLabel(w))}</option>`).join("")}
        <option value="all" ${allWeeks ? "selected" : ""}>전체 주차 모아보기</option>
      </select>
      <button class="btn-sec" data-pw="-1" ${allWeeks || state.pWeek === 0 ? "disabled" : ""}>다음 주 ${ICON.next}</button>
      <div class="seg">${["", ...P_STATUS].map(s => `<button data-ps="${s}" class="${state.pStatus === s ? "on" : ""}">${s || "전체"}</button>`).join("")}</div>
      ${!allWeeks && canEditWeek(weeks[state.pWeek]) ? `<button class="btn-sm" id="btnPWeekSet">주차 설정</button>` : ""}
      <input id="taskQ" placeholder="검색 (업무명·내용·결과)" value="${esc(state.taskQuery)}" style="margin-left:auto;min-width:220px">
      <button class="btn-sec" id="btnNewPWeek">+ 새 주차</button>
      <button class="btn-pri" id="btnNewTask" title="${esc(weekLabel(allWeeks ? weeks[0] : weeks[state.pWeek]))} 주차에 추가">+ 업무 추가</button>
    </div>
    <div class="owner-chips">
      <button data-po="" class="${!state.pOwner ? "on" : ""}">전체 <small>${inScope.length}</small></button>
      ${owners.map(o => `<button data-po="${esc(o)}" class="${state.pOwner === o ? "on" : ""}">${esc(o)} <small>${inScope.filter(t => t.owner === o).length}</small></button>`).join("")}
    </div>
    <div class="stats" style="margin-bottom:16px">
      <div class="card stat"><div><div class="num">${base.length}</div><div class="lbl">전체 업무${state.pOwner ? ` · ${esc(state.pOwner)}` : ""}</div></div></div>
      <div class="card stat"><div><div class="num">${cnt("진행 중")}</div><div class="lbl">진행 중 · 시작 전 ${cnt("시작 전")}</div></div></div>
      <div class="card stat"><div><div class="num">${cnt("완료")}</div><div class="lbl">완료${cnt("중단") ? ` · 중단 ${cnt("중단")}` : ""}</div></div></div>
      <div class="card stat"><div><div class="num">${base.filter(isOverdue).length}</div><div class="lbl">기한초과 (완료예정일 경과)</div></div></div>
    </div>
    ${main}
    <p class="small muted">※ 본인 업무는 ‘수정’으로 고칠 수 있습니다(관리자는 모든 업무). 새 주차를 만들면 이전 주의 진행 중인 업무를 이어받을 수 있습니다. 완료예정일이 그 주 뒤인 업무는 다음 주차에 자동으로 들어갑니다(뒤 주차가 이미 있으면 바로, 없으면 새 주차를 만들 때). ‘팀장만 보기’로 표시한 업무는 팀장과 담당자에게만 보입니다. 결과물 파일(‘파일’ 버튼)은 팀장과 그 업무의 담당자만 보고 올릴 수 있습니다.</p>`;
}

function bindPersonal(el) {
  $("#btnNewPWeek").onclick = () => openNewWeek("report");
  if (!pWeeks().length) return;
  const pws = $("#btnPWeekSet"); if (pws) pws.onclick = () => openWeekSettings("report", pWeeks()[state.pWeek]);
  el.querySelectorAll("[data-pw]").forEach(b => b.onclick = () => { state.pWeek += Number(b.dataset.pw); renderPersonal(); });
  const ws = $("#pWeekSel");
  ws.onchange = () => { state.pWeek = ws.value === "all" ? "all" : Number(ws.value); renderPersonal(); };
  el.querySelectorAll("[data-ps]").forEach(b => b.onclick = () => { state.pStatus = b.dataset.ps; renderPersonal(); });
  el.querySelectorAll("[data-po]").forEach(b => b.onclick = () => { state.pOwner = b.dataset.po; renderPersonal(); });
  const weeks = pWeeks();
  $("#btnNewTask").onclick = () => openTask(state.pWeek === "all" ? weeks[0] : weeks[state.pWeek], null);
  el.querySelectorAll("[data-tfile]").forEach(b => b.onclick = () =>
    downloadTaskFile(Object.values(state.data.taskFiles).flat().find(f => f.id === Number(b.dataset.tfile)), b));
  el.querySelectorAll("[data-tfiles]").forEach(b => b.onclick = () =>
    openTaskFiles(weeks.flatMap(w => w.tasks).find(t => t.wid === Number(b.dataset.tfiles))));
  el.querySelectorAll("[data-tedit]").forEach(b => b.onclick = () => {
    const id = Number(b.dataset.tedit);
    const w = weeks.find(x => x.tasks.some(t => t.wid === id));
    openTask(w, w.tasks.find(t => t.wid === id));
  });
  const tq = $("#taskQ");
  tq.oninput = () => {
    state.taskQuery = tq.value;
    const pos = tq.selectionStart;
    renderPersonal();
    const n = $("#taskQ"); n.focus(); n.setSelectionRange(pos, pos);
  };
}

function openTask(w, t) {
  // 결과물 파일 칸: 팀장, 또는 본인 업무(새 업무는 본인 이름으로 만드는 경우)
  const fileOk = state.user.admin || (t ? t.owner === state.user.name : true);
  const files = t ? state.data.taskFiles[t.root] || [] : [];
  openForm({
    title: `${t ? "업무 수정" : "업무 추가"} · ${weekLabel(w)}`,
    data: t ? { ...t, priority: String(t.priority) } : { status: "진행 중", priority: "2", start: state.data.today },
    fields: [
      [whoField("owner", "담당", t?.owner), { name: "status", label: "상태", type: "select", options: P_STATUS }],
      { name: "name", label: "업무명", required: true },
      { name: "content", label: "내용", type: "textarea", rows: 3 },
      [{ name: "priority", label: "우선순위", type: "select", options: [["4", "★★★★"], ["3", "★★★"], ["2", "★★"], ["1", "★"], ["0", "없음"]] },
       { name: "start", label: "시작일", type: "date" }],
      [{ name: "due", label: "완료예정일", type: "date", help: "이번 주 뒤로 잡으면 다음 주차에도 자동으로 들어갑니다" }, { name: "done", label: "완료일", type: "date" }],
      { name: "result", label: "결과", type: "textarea", rows: 2 },
      ...(fileOk ? taskFileFields(files, t?.owner) : []),
      { name: "memo", label: "메모" },
      { name: "hidden", label: "팀장만 보기 — 다른 팀원에게는 이 업무를 숨깁니다(팀장과 담당자만 봄)", type: "checkbox" },
    ],
    onSave: async v => {
      const row = { owner: v.owner, status: v.status, name: v.name, content: v.content, priority: Number(v.priority),
        start_date: nullIfEmpty(v.start), due: nullIfEmpty(v.due), done: nullIfEmpty(v.done), result: v.result, memo: v.memo,
        hidden: !!v.hidden };
      if (fileOk) checkTaskFiles(v.newfiles);  // 너무 큰 파일은 업무를 저장하기 전에 막는다
      const root = t ? (await must(sb.from("hr_tasks").update(row).eq("id", t.wid)), t.root)
        : (await must(sb.from("hr_tasks").insert({ ...row, sheet: w.sheet }).select("id").single())).id;
      if (fileOk && ((v.newfiles || []).length || files.length)) await saveTaskFiles(root, files, v.keep, v.newfiles);
    },
    onDelete: t && (async () => {
      // 이 업무의 마지막 주차를 지울 때만 결과물 파일도 지운다(파일은 다른 주차로 이어진 같은 업무와 함께 쓴다).
      // 업무를 먼저 지우면 담당자 권한 확인이 안 되므로 파일부터 지운다.
      const files = state.data.taskFiles[t.root] || [];
      const others = state.data.personal.some(x => x.tasks.some(y => y.root === t.root && y.wid !== t.wid));
      if (files.length && !others) {
        await sb.storage.from(TASK_BUCKET).remove(files.map(f => f.path));
        await must(sb.from("hr_task_files").delete().in("id", files.map(f => f.id)));
      }
      return must(sb.from("hr_tasks").delete().eq("id", t.wid));
    }),
  });
}

/* ------------------------------------------------------------ 업무 요청 (팀장만) */
// 팀장(관리자)이 팀원에게 요청한 사항을 기록한다. hr_orders는 관리자만 읽고 쓴다(DB 규칙) — 담당 팀원에게도 보이지 않는다.
const O_STATUS = ["진행 중", "완료", "보류"];
const O_STATUS_CLS = { "진행 중": "ps-run", "완료": "ps-done", "보류": "ps-wait" };
const orderLate = o => o.status === "진행 중" && o.due && o.due < state.data.today;
function renderOrders() {
  const el = $("#page-orders");
  const all = [...(state.data.orders || [])].sort((a, b) => b.order_date.localeCompare(a.order_date) || b.id - a.id);
  state.oStatus ??= "";
  state.oWho ??= "";
  state.oQuery ??= "";
  const q = state.oQuery.trim().toLowerCase();
  const people = ownerOrder(new Set(all.flatMap(o => splitNames(o.assignees))));
  if (state.oWho && !people.includes(state.oWho)) state.oWho = "";
  const base = all.filter(o => !state.oWho || splitNames(o.assignees).includes(state.oWho));
  const list = base.filter(o => (!state.oStatus || o.status === state.oStatus) &&
    (!q || [o.assignees, o.title, o.content, o.result].join("\n").toLowerCase().includes(q)));
  const cnt = s => base.filter(o => o.status === s).length;
  const hl = s => {
    let h = esc(s);
    if (q) h = h.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), m => `<mark>${m}</mark>`);
    return h.replace(/\n/g, "<br>");
  };
  const ymd = s => (s ? fmtDate(s) : "-");
  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">${["", ...O_STATUS].map(s => `<button data-os="${s}" class="${state.oStatus === s ? "on" : ""}">${s || "전체"} ${s ? cnt(s) : base.length}</button>`).join("")}</div>
      <input id="ordQ" placeholder="검색 (요청 사항·내용·결과·담당)" value="${esc(state.oQuery)}" style="margin-left:auto;min-width:220px">
      <button class="btn-sec" id="btnOrdXlsx" ${list.length ? "" : "disabled"}>엑셀 다운로드</button>
      <button class="btn-pri" id="btnNewOrd">+ 업무 요청</button>
    </div>
    <div class="owner-chips">
      <button data-ow="" class="${!state.oWho ? "on" : ""}">전체 <small>${all.length}</small></button>
      ${people.map(n => `<button data-ow="${esc(n)}" class="${state.oWho === n ? "on" : ""}">${esc(n)} <small>${all.filter(o => splitNames(o.assignees).includes(n)).length}</small></button>`).join("")}
    </div>
    <div class="stats" style="margin-bottom:16px">
      <div class="card stat"><div><div class="num">${cnt("진행 중")}</div><div class="lbl">진행 중${state.oWho ? ` · ${esc(state.oWho)}` : ""}</div></div></div>
      <div class="card stat"><div><div class="num">${base.filter(orderLate).length}</div><div class="lbl">기한초과 (진행 중)</div></div></div>
      <div class="card stat"><div><div class="num">${cnt("완료")}</div><div class="lbl">완료</div></div></div>
      <div class="card stat"><div><div class="num">${cnt("보류")}</div><div class="lbl">보류</div></div></div>
    </div>
    <div class="card"><div class="table-wrap"><table class="ptable">
      <thead><tr><th>요청일</th><th>담당</th><th style="width:36%">요청 사항</th><th>기한</th><th>상태</th><th class="ctr">완료</th><th>완료일</th><th>결과·메모</th><th></th></tr></thead>
      <tbody>${list.length ? list.map(o => `<tr>
        <td class="small nowrap">${ymd(o.order_date)}</td>
        <td><div class="who-list">${splitNames(o.assignees).map(who).join("") || `<span class="muted">-</span>`}</div></td>
        <td><div class="pt-name">${hl(o.title)}</div>${o.content ? `<div class="pt-desc">${hl(o.content)}</div>` : ""}</td>
        <td class="small nowrap">${ymd(o.due)}</td>
        <td class="nowrap">${pill(O_STATUS_CLS[o.status] || "t-기타", o.status)}${orderLate(o) ? " " + pill("imp", "기한초과") : ""}</td>
        <td class="ctr"><input type="checkbox" data-odone="${o.id}" ${o.status === "완료" ? "checked" : ""} aria-label="완료"></td>
        <td class="small nowrap">${ymd(o.done)}</td>
        <td class="small">${hl(o.result)}</td>
        <td class="nowrap"><button class="btn-sm" data-oedit="${o.id}">수정</button></td>
      </tr>`).join("") : `<tr><td colspan="9" class="empty">${all.length ? "조건에 맞는 업무 요청이 없습니다." : "아직 기록한 업무 요청이 없습니다. ‘+ 업무 요청’으로 추가하세요."}</td></tr>`}</tbody>
    </table></div></div>
    <p class="small muted">※ 이 메뉴는 팀장(관리자)만 보고 쓸 수 있습니다. 담당 팀원을 포함해 다른 팀원에게는 메뉴도 내용도 보이지 않습니다. ‘완료’를 체크하면 완료일이 오늘로 들어갑니다. Slack에서는 팀원에게 보낸 메시지의 ⋯ 메뉴 → ‘업무 요청으로 기록’으로 바로 저장할 수 있습니다.</p>`;

  el.querySelectorAll("[data-os]").forEach(b => b.onclick = () => { state.oStatus = b.dataset.os; renderOrders(); });
  el.querySelectorAll("[data-ow]").forEach(b => b.onclick = () => { state.oWho = b.dataset.ow; renderOrders(); });
  $("#btnNewOrd").onclick = () => openOrder(null);
  el.querySelectorAll("[data-oedit]").forEach(b => b.onclick = () => openOrder(all.find(o => o.id === Number(b.dataset.oedit))));
  el.querySelectorAll("[data-odone]").forEach(c => c.onchange = async () => {
    c.disabled = true;
    const o = all.find(x => x.id === Number(c.dataset.odone));
    try {
      await must(sb.from("hr_orders").update(c.checked ? { status: "완료", done: o.done || state.data.today } : { status: "진행 중", done: null }).eq("id", o.id));
      await load();
    } catch (err) { alert(err.message || err); c.checked = !c.checked; c.disabled = false; }
  });
  const oq = $("#ordQ");
  oq.oninput = () => {
    state.oQuery = oq.value;
    const pos = oq.selectionStart;
    renderOrders();
    const n = $("#ordQ"); n.focus(); n.setSelectionRange(pos, pos);
  };
  $("#btnOrdXlsx").onclick = async ev => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await downloadXlsx(`업무요청_${state.data.today}.xlsx`, "업무 요청",
        ["요청일", "담당", "요청 사항", "세부 내용", "기한", "상태", "완료일", "결과·메모"],
        list.map(o => [o.order_date, o.assignees, o.title, o.content, o.due || "", o.status, o.done || "", o.result]));
    } catch (err) { alert(`엑셀 파일을 만들지 못했습니다. (${err.message || err})`); }
    btn.disabled = false;
  };
}
function openOrder(o) {
  openForm({
    title: o ? "업무 요청 수정" : "업무 요청 기록",
    data: o || { order_date: state.data.today, status: "진행 중", assignees: state.oWho || "" },
    fields: [
      [{ name: "order_date", label: "요청일", type: "date", required: true }, { name: "due", label: "기한", type: "date" }],
      { name: "assignees", label: "담당 팀원 (여럿 선택 가능)", type: "checks", options: state.data.members.map(m => m.name) },
      { name: "title", label: "요청 사항", required: true, placeholder: "예: AI 세미나 결의 진행" },
      { name: "content", label: "세부 내용", type: "textarea", rows: 3 },
      [{ name: "status", label: "상태", type: "select", options: O_STATUS }, { name: "done", label: "완료일", type: "date", help: "비워 두고 ‘완료’로 저장하면 오늘 날짜" }],
      { name: "result", label: "결과·메모", type: "textarea", rows: 2 },
    ],
    onSave: v => {
      const row = { order_date: v.order_date, assignees: v.assignees, title: v.title, content: v.content, due: nullIfEmpty(v.due),
        status: v.status, done: v.status === "완료" ? (v.done || state.data.today) : nullIfEmpty(v.done), result: v.result };
      return o ? must(sb.from("hr_orders").update(row).eq("id", o.id)) : must(sb.from("hr_orders").insert(row));
    },
    onDelete: o && (() => must(sb.from("hr_orders").delete().eq("id", o.id))),
  });
}

/* ------------------------------------------------------------ 개인별업무 결과물 파일 */
// 비공개 저장소 hr-task-files에 '<원래 업무 id>/<무작위 id>.<확장자>'로 두고, 목록은 hr_task_files.
// 보기·올리기·지우기는 팀장(관리자)과 그 업무의 담당자만(DB 규칙). 다른 팀원에게는 버튼도 파일 이름도 보이지 않는다.
const TASK_BUCKET = "hr-task-files", TASK_FILE_MAX = 30 * 1024 * 1024;
const canTaskFiles = t => !!state.user && (state.user.admin || t.owner === state.user.name);
function taskFilesCell(t) {
  if (!canTaskFiles(t)) return "";
  const files = state.data.taskFiles[t.root] || [];
  return `<div class="tf-box">${files.map(f =>
    `<button type="button" class="link att-dl tf-dl" data-tfile="${f.id}" title="${esc(`${fileSize(f.size)} · ${f.uploader || ""} 올림`)}">${ICON.clip}${esc(f.name)}</button>`).join("")}
    <button type="button" class="btn-sm tf-btn" data-tfiles="${t.wid}" title="결과물 파일 — 팀장과 담당자만 봅니다">${ICON.clip}${files.length ? " 파일 관리" : " 파일 첨부"}</button></div>`;
}
async function downloadTaskFile(f, btn) {
  if (!f) return;
  btn.disabled = true;
  try {
    const { data, error } = await sb.storage.from(TASK_BUCKET).createSignedUrl(f.path, 60, { download: f.name });
    if (error) throw new Error(error.message);
    const a = document.createElement("a"); a.href = data.signedUrl; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
  } catch (err) { alert(`파일을 내려받지 못했습니다. (${err.message || err})`); }
  btn.disabled = false;
}
function openTaskFiles(t) {
  if (!t) return;
  const files = state.data.taskFiles[t.root] || [];
  openForm({
    title: `결과물 파일 · ${t.name || "(업무명 없음)"}`,
    fields: taskFileFields(files, t.owner),
    onSave: v => { checkTaskFiles(v.newfiles); return saveTaskFiles(t.root, files, v.keep, v.newfiles); },
  });
}
// 업무 추가·수정 창과 파일 창이 같이 쓰는 입력 칸
function taskFileFields(files, ownerName) {
  return [
    { type: "note", help: `결과물 파일 — 팀장과 담당자${ownerName ? `(${ownerName})` : ""}만 보고 내려받을 수 있습니다. 다음 주차로 이어진 같은 업무에도 함께 보입니다.` },
    ...(files.length ? [{ name: "keep", label: "올린 파일 (체크를 풀면 저장할 때 삭제)", type: "checks",
      options: files.map(f => [String(f.id), `${f.name} (${fileSize(f.size)} · ${f.uploader || ""})`]), value: files.map(f => String(f.id)).join(", ") }] : []),
    { name: "newfiles", label: "결과물 파일 올리기", type: "file", help: "여러 개를 한 번에 고를 수 있습니다. 파일 하나는 30MB까지." },
  ];
}
function checkTaskFiles(add) {
  const big = (add || []).find(f => f.size > TASK_FILE_MAX);
  if (big) throw new Error(`‘${big.name}’은(는) 30MB를 넘습니다. 원드라이브에 올리고 결과 칸에 링크를 적어 주세요.`);
}
async function saveTaskFiles(root, files, keepVal, add) {
  const keep = new Set(splitNames(keepVal));
  const gone = files.filter(f => !keep.has(String(f.id)));
  for (const file of add || []) {
    const ext = (file.name.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1];
    const path = `${root}/${crypto.randomUUID()}${ext ? "." + ext.toLowerCase() : ""}`;
    const { error } = await sb.storage.from(TASK_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (error) throw new Error(`‘${file.name}’을(를) 올리지 못했습니다. (${error.message})`);
    try {
      await must(sb.from("hr_task_files").insert({ task_root: root, path, name: file.name, size: file.size, uploader: state.user.name }));
    } catch (err) { await sb.storage.from(TASK_BUCKET).remove([path]); throw err; }
  }
  if (gone.length) {
    await sb.storage.from(TASK_BUCKET).remove(gone.map(f => f.path));
    await must(sb.from("hr_task_files").delete().in("id", gone.map(f => f.id)));
  }
}

/* ------------------------------------------------------------ 업무 › 아이디어 인벤토리 */
// 팀원 누구나 아이디어를 올리고 공감·의견을 단다. 수정·삭제는 작성자·관리자.
// 진행 상태와 팀장 의견은 관리자(팀장)만 바꾼다(DB 트리거 hr_ideas_guard가 막음).
const IDEA_STATUS = ["제안", "검토 중", "채택", "보류", "완료"];
const IDEA_STATUS_CLS = { "제안": "ps-wait", "검토 중": "ps-run", "채택": "ps-done", "보류": "s-완료", "완료": "s-최종" };
const IDEA_AREAS = ["성과평가", "사전협의", "현황조사", "만족도조사", "공통·기타"];
const kstDay = ts => iso(new Date(ts));
function renderIdeas() {
  const el = $("#page-ideas");
  const f = (state.ideaFilter ??= { status: "", area: "", q: "", sort: "new" });
  state.ideaOpen ??= new Set();
  const likes = {}, cmts = {};
  state.data.ideaLikes.forEach(l => (likes[l.idea_id] ||= []).push(l));
  state.data.ideaComments.forEach(c => (cmts[c.idea_id] ||= []).push(c));
  const q = f.q.trim().toLowerCase();
  const inArea = state.data.ideas.filter(i => !f.area || i.area === f.area);
  const list = inArea.filter(i => (!f.status || i.status === f.status) &&
    (!q || [i.title, i.body, i.author, i.lead_note, ...(cmts[i.id] || []).map(c => c.body)].join("\n").toLowerCase().includes(q)))
    .sort((a, b) => (f.sort === "like" ? (likes[b.id] || []).length - (likes[a.id] || []).length : 0) || b.created_at.localeCompare(a.created_at));
  const hl = s => {
    let h = esc(s);
    if (q) h = h.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), m => `<mark>${m}</mark>`);
    return h;
  };
  const cnt = s => inArea.filter(i => i.status === s).length;
  const me = state.user.email;
  const card = i => {
    const lk = likes[i.id] || [], cs = cmts[i.id] || [];
    const mine = lk.some(l => l.email.toLowerCase() === me);
    const open = state.ideaOpen.has(i.id);
    return `<div class="card idea-card ${areaCls(i.area)}">
      <div class="idea-head">
        ${i.area ? `<span class="idea-area">${esc(i.area)}</span>` : ""}${pill(IDEA_STATUS_CLS[i.status] || "ps-wait", i.status || "제안")}
        <h3>${hl(i.title)}</h3>
        ${canEdit(i) ? `<button class="btn-sm" data-iedit="${i.id}">수정</button>` : ""}
      </div>
      <div class="idea-meta">${avatar(i.author)} ${esc(i.author)} · ${fmtDate(kstDay(i.created_at))}</div>
      ${i.body ? `<div class="idea-body">${hl(i.body)}</div>` : ""}
      ${i.lead_note ? `<div class="idea-lead"><b>팀장 의견</b> ${hl(i.lead_note)}</div>` : ""}
      <div class="idea-foot">
        <button class="idea-like ${mine ? "on" : ""}" data-ilike="${i.id}" title="${esc(lk.map(l => l.name).filter(Boolean).join(", ") || "공감하기")}">${mine ? "♥" : "♡"} 공감 ${lk.length}</button>
        <button class="idea-cbtn ${open ? "on" : ""}" data-icmt="${i.id}">💬 의견 ${cs.length}</button>
      </div>
      ${open ? `<div class="idea-cmts">
        ${cs.map(c => `<div class="idea-c"><div class="idea-cm">${avatar(c.author)} <b>${esc(c.author)}</b> <span class="muted">${fmtDT(c.created_at)}</span>
          ${canEdit(c) ? `<button class="link-btn small" data-icdel="${c.id}">삭제</button>` : ""}</div><div class="idea-cb">${hl(c.body)}</div></div>`).join("")}
        <form class="idea-cform" data-icform="${i.id}"><textarea name="body" rows="2" placeholder="의견을 남겨 주세요" required></textarea><button class="btn-sm">등록</button></form>
      </div>` : ""}
    </div>`;
  };
  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">${["", ...IDEA_STATUS].map(s => `<button data-ist="${s}" class="${f.status === s ? "on" : ""}">${s || "전체"} ${s ? cnt(s) : inArea.length}</button>`).join("")}</div>
      <select id="ideaArea"><option value="">전체 영역</option>${IDEA_AREAS.map(a => `<option ${f.area === a ? "selected" : ""}>${a}</option>`).join("")}</select>
      <div class="seg"><button data-isort="new" class="${f.sort === "new" ? "on" : ""}">최신순</button><button data-isort="like" class="${f.sort === "like" ? "on" : ""}">공감순</button></div>
      <input id="ideaQ" placeholder="검색 (제목·내용·의견)" value="${esc(f.q)}" style="margin-left:auto;min-width:200px">
      <button class="btn-pri" id="btnNewIdea">+ 아이디어</button>
    </div>
    ${list.length ? `<div class="idea-list">${list.map(card).join("")}</div>`
      : `<div class="card empty">${state.data.ideas.length ? "조건에 맞는 아이디어가 없습니다." : "아직 올라온 아이디어가 없습니다. ‘+ 아이디어’로 첫 아이디어를 올려 주세요."}</div>`}
    <p class="small muted">※ 팀원 누구나 아이디어를 올리고 공감·의견을 남길 수 있습니다. 수정·삭제는 작성자(관리자는 모두), 진행 상태(제안 → 검토 중 → 채택·보류 → 완료)와 팀장 의견은 팀장이 정합니다.</p>`;

  el.querySelectorAll("[data-ist]").forEach(b => b.onclick = () => { f.status = b.dataset.ist; renderIdeas(); });
  el.querySelectorAll("[data-isort]").forEach(b => b.onclick = () => { f.sort = b.dataset.isort; renderIdeas(); });
  $("#ideaArea").onchange = ev => { f.area = ev.target.value; renderIdeas(); };
  const iq = $("#ideaQ");
  iq.oninput = () => { f.q = iq.value; const pos = iq.selectionStart; renderIdeas(); const n = $("#ideaQ"); n.focus(); n.setSelectionRange(pos, pos); };
  $("#btnNewIdea").onclick = () => openIdea(null);
  el.querySelectorAll("[data-iedit]").forEach(b => b.onclick = () => openIdea(state.data.ideas.find(i => i.id === Number(b.dataset.iedit))));
  el.querySelectorAll("[data-icmt]").forEach(b => b.onclick = () => {
    const id = Number(b.dataset.icmt);
    state.ideaOpen.has(id) ? state.ideaOpen.delete(id) : state.ideaOpen.add(id);
    renderIdeas();
    if (state.ideaOpen.has(id)) el.querySelector(`[data-icform="${id}"] textarea`)?.focus();
  });
  el.querySelectorAll("[data-ilike]").forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.ilike);
    const mine = state.data.ideaLikes.some(l => l.idea_id === id && l.email.toLowerCase() === me);
    b.disabled = true;
    try {
      await must(mine ? sb.from("hr_idea_likes").delete().eq("idea_id", id).eq("email", me)
        : sb.from("hr_idea_likes").insert({ idea_id: id, name: state.user.name }));
      await load();
    } catch (err) { alert(err.message || err); b.disabled = false; }
  });
  el.querySelectorAll("[data-icform]").forEach(fm => fm.onsubmit = async ev => {
    ev.preventDefault();
    const body = fm.elements.body.value.trim();
    if (!body) return;
    fm.querySelector("button").disabled = true;
    try {
      await must(sb.from("hr_idea_comments").insert({ idea_id: Number(fm.dataset.icform), author: state.user.name, body }));
      await load();
    } catch (err) { alert(err.message || err); fm.querySelector("button").disabled = false; }
  });
  el.querySelectorAll("[data-icdel]").forEach(b => b.onclick = async () => {
    if (!confirm("이 의견을 삭제할까요?")) return;
    try { await must(sb.from("hr_idea_comments").delete().eq("id", Number(b.dataset.icdel))); await load(); }
    catch (err) { alert(err.message || err); }
  });
}
function openIdea(i) {
  const admin = state.user.admin;
  openForm({
    title: i ? "아이디어 수정" : "아이디어 올리기",
    data: i || { author: state.user.name, status: "제안" },
    fields: [
      { name: "title", label: "아이디어", required: true, placeholder: "예: 사전협의 검토의견서 표준 문구집 만들기" },
      [{ name: "area", label: "업무영역", type: "select", options: [["", "선택 안 함"], ...IDEA_AREAS] }, whoField("author", "제안자", i?.author)],
      { name: "body", label: "내용", type: "textarea", rows: 6, placeholder: "배경·하려는 것·기대 효과 등을 자유롭게 적어 주세요" },
      ...(admin ? [{ name: "status", label: "진행 상태 (팀장)", type: "select", options: IDEA_STATUS },
                   { name: "lead_note", label: "팀장 의견", type: "textarea", rows: 2 }]
        : [{ type: "note", help: "진행 상태(제안 → 검토 중 → 채택·보류 → 완료)와 팀장 의견은 팀장이 정합니다." }]),
    ],
    onSave: v => {
      const row = { title: v.title, area: v.area, author: v.author, body: v.body, ...(admin ? { status: v.status, lead_note: v.lead_note } : {}) };
      return i ? must(sb.from("hr_ideas").update(row).eq("id", i.id)) : must(sb.from("hr_ideas").insert(row));
    },
    onDelete: i && canEdit(i) && (() => must(sb.from("hr_ideas").delete().eq("id", i.id))),
  });
}

/* ------------------------------------------------------------ 공용 PC 사용대장 */
// 일시는 timestamptz로 저장하고, 화면에서는 보는 사람 PC 시간대(한국)로 보여준다.
function localDT(ts) {
  const d = new Date(ts), z = n => String(n).padStart(2, "0");
  return `${iso(d)}T${z(d.getHours())}:${z(d.getMinutes())}`;
}
function fmtDT(ts, sameDayAs) {
  if (!ts) return "";
  const [day, hm] = localDT(ts).split("T");
  return sameDayAs && localDT(sameDayAs).startsWith(day) ? hm : `${fmtDate(day)} ${hm}`;
}
function pcDuration(r) {
  const min = Math.round((new Date(r.end_at) - new Date(r.start_at)) / 60000);
  return min < 60 ? `${min}분` : `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ""}`;
}

function renderPcLog() {
  const all = [...state.data.pclog].sort((a, b) => b.start_at.localeCompare(a.start_at));
  const months = [...new Set(all.map(r => localDT(r.start_at).slice(0, 7)))];
  state.pcMonth ??= state.data.today.slice(0, 7);
  const list = all.filter(r => !state.pcMonth || localDT(r.start_at).startsWith(state.pcMonth));
  const inUse = all.filter(r => !r.end_at);
  $("#page-pclog").innerHTML = `
    <div class="toolbar">
      <select id="pcMonth"><option value="">전체 기간</option>
        ${[...new Set([state.data.today.slice(0, 7), ...months])].sort().reverse().map(m =>
          `<option value="${m}" ${m === state.pcMonth ? "selected" : ""}>${m.replace("-", "년 ")}월</option>`).join("")}</select>
      <span class="muted">${list.length}건</span>
      ${inUse.length ? `<span class="small">${pill("ps-run", "사용 중")} ${inUse.map(r => esc(r.user_name)).join(", ")}</span>` : ""}
      <button class="btn-sec" style="margin-left:auto" id="btnPcXlsx" ${list.length ? "" : "disabled"}>엑셀 다운로드</button>
      <button class="btn-pri" id="btnNewPc">+ 사용 기록</button>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>사용시작</th><th>사용종료</th><th>사용시간</th><th>사용자</th><th style="width:40%">사용용도</th><th></th></tr></thead>
      <tbody>${list.length ? list.map(r => `<tr>
        <td class="nowrap">${fmtDT(r.start_at)}</td>
        <td class="nowrap">${r.end_at ? fmtDT(r.end_at, r.start_at) : pill("ps-run", "사용 중")}</td>
        <td class="nowrap small">${r.end_at ? pcDuration(r) : "-"}</td>
        <td>${who(r.user_name)}</td>
        <td>${esc(r.purpose)}</td>
        <td class="nowrap">${canEdit(r) ? `${r.end_at ? "" : `<button class="btn-sm" data-pcend="${r.id}">사용 종료</button> `}<button class="btn-sm" data-pcedit="${r.id}">수정</button>` : ""}</td>
      </tr>`).join("") : `<tr><td colspan="6" class="empty">기록이 없습니다.</td></tr>`}</tbody>
    </table></div></div>`;
  $("#pcMonth").onchange = ev => { state.pcMonth = ev.target.value; renderPcLog(); };
  $("#btnNewPc").onclick = () => openPcLog(null);
  $("#btnPcXlsx").onclick = async ev => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await downloadXlsx(`공용PC_사용대장_${state.pcMonth || "전체"}.xlsx`, "사용대장",
        ["사용시작", "사용종료", "사용시간", "사용자", "사용용도"],
        [...list].reverse().map(r => [localDT(r.start_at).replace("T", " "), r.end_at ? localDT(r.end_at).replace("T", " ") : "사용 중",
          r.end_at ? pcDuration(r) : "", r.user_name, r.purpose]));
    } catch (err) { alert(`엑셀 파일을 만들지 못했습니다. (${err.message || err})`); }
    btn.disabled = false;
  };
  $("#page-pclog").querySelectorAll("[data-pcedit]").forEach(b => b.onclick = () =>
    openPcLog(state.data.pclog.find(r => r.id === Number(b.dataset.pcedit))));
  $("#page-pclog").querySelectorAll("[data-pcend]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    try {
      await must(sb.from("hr_pc_log").update({ end_at: new Date().toISOString() }).eq("id", Number(b.dataset.pcend)));
      await load();
    } catch (err) { alert(err.message || err); b.disabled = false; }
  });
}
// SheetJS는 엑셀 다운로드를 누를 때만 불러온다.
let xlsxLib;
function loadXlsx() {
  return xlsxLib ||= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
    s.onload = () => ok(window.XLSX);
    s.onerror = () => { xlsxLib = null; fail(new Error("엑셀 라이브러리를 불러오지 못했습니다")); };
    document.head.appendChild(s);
  });
}
async function downloadXlsx(filename, sheet, header, rows) {
  const XLSX = await loadXlsx();
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws["!cols"] = header.map((h, i) => ({ wch: Math.min(60, Math.max(h.length * 2, ...rows.map(r => String(r[i] ?? "").length * 1.6)) + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.writeFile(wb, filename);
}

function openPcLog(r) {
  openForm({
    title: r ? "공용 PC 사용 기록 수정" : "공용 PC 사용 기록",
    data: r ? { ...r, start_at: localDT(r.start_at), end_at: r.end_at ? localDT(r.end_at) : "" }
      : { start_at: localDT(new Date()) },
    fields: [
      whoField("user_name", "사용자", r?.user_name),
      [{ name: "start_at", label: "사용시작 일시", type: "datetime-local", required: true },
       { name: "end_at", label: "사용종료 일시", type: "datetime-local", help: "사용 중이면 비워 두고, 끝나면 목록의 ‘사용 종료’를 누르세요." }],
      { name: "purpose", label: "사용용도", required: true, placeholder: "예: 사전협의 자료 다운로드, 배포 실행" },
    ],
    onSave: v => {
      // datetime-local 값은 시간대가 없으므로 이 PC 시간대 기준으로 변환해 저장한다
      const row = { user_name: v.user_name, purpose: v.purpose, start_at: new Date(v.start_at).toISOString(),
        end_at: v.end_at ? new Date(v.end_at).toISOString() : null };
      if (row.end_at && row.end_at < row.start_at) throw new Error("사용종료 일시가 사용시작보다 빠릅니다.");
      return r ? must(sb.from("hr_pc_log").update(row).eq("id", r.id)) : must(sb.from("hr_pc_log").insert(row));
    },
    onDelete: r && (() => must(sb.from("hr_pc_log").delete().eq("id", r.id))),
  });
}

/* ------------------------------------------------------------ 업무 › 회의록 */
// 팀원 누구나 읽기·작성, 수정·삭제는 작성자·관리자. 내용 칸은 주간업무처럼 -·○·* 개조식 표시를 살린다.
const MIN_KINDS = ["팀 회의", "외부 회의", "간담회", "기타"];
// 첨부 파일: 비공개 저장소 hr-minutes에 '<회의록 id>/<무작위 id>.<확장자>'로 두고, 원래 이름은 files 칸에 둔다.
const MIN_BUCKET = "hr-minutes", MIN_FILE_MAX = 30 * 1024 * 1024;
const fileSize = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
async function uploadMinuteFile(id, file) {
  const key = crypto.randomUUID();
  const ext = (file.name.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1];
  const path = `${id}/${key}${ext ? "." + ext.toLowerCase() : ""}`;
  const { error } = await sb.storage.from(MIN_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Error(`‘${file.name}’을(를) 올리지 못했습니다. (${error.message})`);
  return { key, path, name: file.name, size: file.size, by: state.user.name, at: new Date().toISOString() };
}
// 내려받기: 1분짜리 서명 링크(원래 파일 이름으로 저장)
async function downloadMinuteFile(f, btn) {
  if (!f) return;
  btn.disabled = true;
  try {
    const { data, error } = await sb.storage.from(MIN_BUCKET).createSignedUrl(f.path, 60, { download: f.name });
    if (error) throw new Error(error.message);
    const a = document.createElement("a"); a.href = data.signedUrl; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
  } catch (err) { alert(`파일을 내려받지 못했습니다. (${err.message || err})`); }
  btn.disabled = false;
}
function renderMinutes() {
  const f = (state.minFilter ??= { kind: "", month: "", q: "" });
  const all = [...state.data.minutes].sort((a, b) => b.meet_date.localeCompare(a.meet_date) || b.id - a.id);
  const months = [...new Set(all.map(r => r.meet_date.slice(0, 7)))];
  const q = f.q.trim().toLowerCase();
  const list = all.filter(r => (!f.kind || r.kind === f.kind) && (!f.month || r.meet_date.startsWith(f.month))
    && (!q || [r.title, r.place, r.attendees, r.guests, r.agenda, r.body, r.decisions, r.actions].join("\n").toLowerCase().includes(q)));
  const chip = (v, l) => `<button data-mk="${esc(v)}" class="${f.kind === v ? "on" : ""}">${esc(l)}</button>`;
  $("#page-minutes").innerHTML = `
    <div class="toolbar">
      <div class="seg">${chip("", "전체")}${MIN_KINDS.map(k => chip(k, k)).join("")}</div>
      <select id="minMonth"><option value="">전체 기간</option>${months.map(m =>
        `<option value="${m}" ${m === f.month ? "selected" : ""}>${m.replace("-", "년 ")}월</option>`).join("")}</select>
      <input id="minQ" placeholder="제목·내용·참석자로 찾기" value="${esc(f.q)}" style="margin-left:auto;min-width:220px">
      <button class="btn-pri" id="btnNewMin">+ 회의록 작성</button>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>회의일</th><th>구분</th><th style="width:40%">제목</th><th>참석자</th><th>작성자</th></tr></thead>
      <tbody>${list.length ? list.map(r => {
        const names = splitNames(r.attendees);
        return `<tr class="row-link" data-min="${r.id}">
          <td class="nowrap">${esc(r.meet_date.replaceAll("-", "."))}</td>
          <td class="nowrap">${pill("mk", r.kind)}</td>
          <td><b>${esc(r.title)}</b>${(r.files || []).length ? ` <span class="att-n" title="첨부 ${r.files.length}개">${ICON.clip}${r.files.length}</span>` : ""}${r.place ? `<div class="pt-desc">${esc(r.place)}</div>` : ""}</td>
          <td><span class="av-row">${names.slice(0, 6).map(n => avatar(n)).join("")}${names.length > 6 ? `<small class="muted"> 외 ${names.length - 6}</small>` : ""}</span>
            ${r.guests ? `<div class="pt-desc">외부: ${esc(r.guests)}</div>` : ""}</td>
          <td class="nowrap small">${esc(r.author)}</td></tr>`;
      }).join("") : `<tr><td colspan="5" class="empty">${all.length ? "조건에 맞는 회의록이 없습니다." : "아직 회의록이 없습니다. ‘+ 회의록 작성’으로 첫 회의록을 남겨 보세요."}</td></tr>`}</tbody>
    </table></div></div>`;
  const el = $("#page-minutes");
  el.querySelectorAll("[data-mk]").forEach(b => b.onclick = () => { f.kind = b.dataset.mk; renderMinutes(); });
  $("#minMonth").onchange = ev => { f.month = ev.target.value; renderMinutes(); };
  $("#minQ").oninput = ev => {
    f.q = ev.target.value; const pos = ev.target.selectionStart;
    renderMinutes(); const n = $("#minQ"); n.focus(); n.setSelectionRange(pos, pos);
  };
  $("#btnNewMin").onclick = () => editMinutes(null);
  el.querySelectorAll("[data-min]").forEach(tr => tr.onclick = () => viewMinutes(state.data.minutes.find(r => r.id === Number(tr.dataset.min))));
}
// 읽기 화면: 개조식 내용을 보기 좋게. 작성자·관리자에게는 '수정' 버튼
// 회의록 본문: 개조식 기호(□ ○ - * ※ 등)를 그대로 보이고, 기호 단계마다 들여쓴다(줄이 넘어가도 기호 뒤에 맞춤).
const MIN_LEVELS = [[/^[□■◆◇▶▷]/, 0], [/^[○◯ㅇ●◦]/, 1], [/^[-–—‐]/, 2], [/^[*·•※⋅]/, 3]];
function formatMinutes(text) {
  return String(text || "").split("\n").map(raw => {
    const ln = raw.trim();
    if (!ln) return `<div class="mx-gap"></div>`;
    const hit = MIN_LEVELS.find(([re]) => re.test(ln));
    if (!hit) return `<div class="mx-p">${esc(ln)}</div>`;
    const sym = ln[0], rest = ln.slice(1).replace(/^\s+/, "");
    return `<div class="mx mx-${hit[1]}"><span class="mx-sym">${esc(sym)}</span><span>${esc(rest)}</span></div>`;
  }).join("");
}
const MIN_ACT_STATUS = ["진행", "완료"];
const isIsoDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
function actionTable(r) {
  const items = r.action_items || [];
  if (!items.length && !r.actions) return "";
  const today = state.data.today;
  return `<section class="min-sec"><h4>후속 조치${items.length ? ` <span class="sub">${items.filter(a => a.status === "완료").length}/${items.length} 완료</span>` : ""}</h4>
    ${items.length ? `<div class="table-wrap"><table class="act-tbl"><thead><tr><th>담당</th><th>할 일</th><th>기한</th><th>상태</th></tr></thead><tbody>
      ${items.map(a => `<tr class="${a.status === "완료" ? "done" : ""}"><td class="nowrap">${a.who ? `${avatar(a.who)} ${esc(a.who)}` : "-"}</td><td>${esc(a.task)}</td>
        <td class="small">${!a.due ? "-" : isIsoDate(a.due) ? `<span class="nowrap">${fmtDate(a.due)}${a.status !== "완료" && a.due < today ? " " + pill("imp", "기한초과") : ""}</span>` : esc(a.due)}</td>
        <td>${pill(a.status === "완료" ? "s-최종" : "s-진행중", a.status || "진행")}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${r.actions ? `<div class="txt min-txt">${formatMinutes(r.actions)}</div>` : ""}</section>`;
}
function viewMinutes(r) {
  const dlg = $("#formDialog");
  const sec = (label, text) => text ? `<section class="min-sec"><h4>${label}</h4><div class="txt min-txt">${formatMinutes(text)}</div></section>` : "";
  const names = splitNames(r.attendees);
  dlg.innerHTML = `<form method="dialog" class="dlg min-view">
    <div class="small muted">${esc(r.meet_date.replaceAll("-", "."))} · ${esc(r.kind)}${r.place ? " · " + esc(r.place) : ""}</div>
    <h3>${esc(r.title)}</h3>
    <div class="min-who">${names.map(n => `<span class="chip">${avatar(n)}${esc(n)}</span>`).join("")}
      ${r.guests ? `<span class="small muted">외부 참석: ${esc(r.guests)}</span>` : ""}</div>
    ${sec("안건", r.agenda)}${sec("회의 내용", r.body)}${sec("결정 사항", r.decisions)}${actionTable(r)}
    ${(r.files || []).length ? `<section class="min-sec"><h4>첨부 파일</h4><ul class="att-list">${r.files.map(f =>
      `<li><button type="button" class="link att-dl" data-file="${esc(f.key)}">${ICON.clip}${esc(f.name)}</button><span class="small muted">${fileSize(f.size)} · ${esc(f.by || "")}</span></li>`).join("")}</ul></section>` : ""}
    ${safeUrl(r.link) ? `<p><a class="link" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">관련 자료 열기</a></p>` : ""}
    <div class="small muted">작성 ${esc(r.author)} · 마지막 수정 ${esc(fmtDT(r.updated_at))}</div>
    <div class="dlg-actions">
      ${canEdit(r) ? `<button type="button" class="btn-sec" data-medit>수정</button>` : ""}
      <button type="button" class="btn-sec btn-hwp" data-mhwp style="margin-right:auto" title="한글(HWPX) 파일로 내려받기">다운로드</button>
      <button value="cancel" class="btn-pri">닫기</button></div></form>`;
  $("[data-mhwp]", dlg).onclick = ev => downloadMinutesHwpx(r, ev.currentTarget);
  const b = $("[data-medit]", dlg);
  if (b) b.onclick = () => { dlg.close(); editMinutes(r); };
  dlg.querySelectorAll("[data-file]").forEach(x => x.onclick = () => downloadMinuteFile(r.files.find(f => f.key === x.dataset.file), x));
  dlg.showModal();
}
function editMinutes(r) {
  const names = state.data.members.map(m => m.name);
  openForm({
    title: r ? "회의록 수정" : "회의록 작성",
    data: r || { meet_date: state.data.today, kind: "팀 회의", attendees: state.user.name },
    fields: [
      [{ name: "meet_date", label: "회의일", type: "date", required: true }, { name: "kind", label: "구분", type: "select", options: MIN_KINDS }],
      { name: "title", label: "제목", required: true, placeholder: "예: 11월 3주차 팀 회의" },
      [{ name: "place", label: "장소", placeholder: "예: 소회의실, 온라인(Teams)" }, { name: "link", label: "관련 자료 링크", type: "url", placeholder: "https://… (원드라이브 등)" }],
      { name: "attendees", label: "참석자(팀원)", type: "checks", options: names },
      { name: "guests", label: "외부 참석자", placeholder: "예: 중기부 홍길동 사무관" },
      { name: "agenda", label: "안건", type: "textarea", rows: 3 },
      { name: "body", label: "회의 내용", type: "textarea", rows: 8, help: "□ ○ - * ※ 같은 기호를 줄 앞에 쓰면 그대로 보이고 단계별로 들여씁니다 (□ > ○ > - > *)." },
      { name: "decisions", label: "결정 사항", type: "textarea", rows: 3 },
      { name: "action_items", label: "후속 조치", type: "rows", help: "담당·할 일·기한을 행마다 적습니다. 기한은 달력 버튼으로 날짜를 고르거나 ‘차기 회의 전’처럼 글로 적습니다. 한글·엑셀 표를 복사해 아무 칸에 붙여넣으면 여러 행이 한 번에 들어갑니다(머리글 ‘조치 사항·담당·기한’ 인식).",
        columns: [{ key: "who", label: "담당", width: "17%", list: names, placeholder: "이름", alias: ["담당자", "담당기관", "주관"] },
                  { key: "task", label: "할 일", placeholder: "예: 간담회 자료집 인쇄", alias: ["조치 사항", "조치사항", "조치", "후속 조치", "내용", "추진 사항"] },
                  { key: "due", label: "기한", type: "datetext", width: "24%", alias: ["일정", "기간", "완료 기한"], placeholder: "날짜 또는 예: 차기 회의 전", list: ["차기 회의 전", "이번 주 내", "다음 주 내", "이번 달 내", "상시"] },
                  { key: "status", label: "상태", type: "select", options: MIN_ACT_STATUS, fill: "진행", width: "14%", alias: ["진행 상태", "진행상황"] }] },
      ...(r?.actions ? [{ name: "actions", label: "후속 조치 (예전에 글로 적은 내용)", type: "textarea", rows: 3,
        help: "표로 옮겨 적은 뒤 이 칸을 비우면 사라집니다." }] : []),
      ...(r && (r.files || []).length ? [{ name: "keep", label: "첨부 파일 (체크를 풀면 저장할 때 삭제)", type: "checks",
        options: r.files.map(f => [f.key, `${f.name} (${fileSize(f.size)})`]), value: r.files.map(f => f.key).join(", ") }] : []),
      { name: "newfiles", label: "파일 첨부", type: "file", help: "여러 개를 한 번에 고를 수 있습니다. 파일 하나는 30MB까지." },
    ],
    onSave: async v => {
      if (v.link && !safeUrl(v.link)) throw new Error("관련 자료 링크는 http:// 또는 https://로 시작해야 합니다.");
      const add = v.newfiles || [];
      const big = add.find(f => f.size > MIN_FILE_MAX);
      if (big) throw new Error(`‘${big.name}’은(는) 30MB를 넘습니다. 원드라이브에 올리고 ‘관련 자료 링크’로 연결하세요.`);
      const keep = new Set(splitNames(v.keep));
      const { keep: _k, newfiles: _n, ...row } = v;
      if (!r) row.author = state.user.name;
      const id = r ? r.id : (await must(sb.from("hr_minutes").insert(row).select("id").single())).id;
      const kept = r ? (r.files || []).filter(f => keep.has(f.key)) : [];
      const gone = r ? (r.files || []).filter(f => !keep.has(f.key)) : [];
      const uploaded = [];
      for (const file of add) uploaded.push(await uploadMinuteFile(id, file));
      if (gone.length) await sb.storage.from(MIN_BUCKET).remove(gone.map(f => f.path));
      const files = [...kept, ...uploaded];
      if (r) return must(sb.from("hr_minutes").update({ ...row, files }).eq("id", id));
      if (files.length) return must(sb.from("hr_minutes").update({ files }).eq("id", id));
    },
    onDelete: r && canEdit(r) && (async () => {
      if ((r.files || []).length) await sb.storage.from(MIN_BUCKET).remove(r.files.map(f => f.path));
      return must(sb.from("hr_minutes").delete().eq("id", r.id));
    }),
  });
  $("#formDialog form").classList.add("dlg-wide");  // 후속 조치 표가 들어가므로 보기 화면처럼 넓게
}

/* ------------------------------------------------------------ 사무용품 신청대장 */
// 구분 = 신청 순서(오래된 것부터 1). 금액 = 회원가 × 수량. 신청은 팀원 누구나, 수정·삭제는 본인·관리자.
const won = n => Number(n || 0).toLocaleString("ko-KR");
const SUP_STATUS = ["신청", "확인", "완료"];
const safeUrl = u => (/^https?:\/\//i.test(u || "") ? u : "");
function renderSupply() {
  const asc = [...state.data.supply].sort((a, b) => a.req_date.localeCompare(b.req_date) || a.id - b.id);
  const no = new Map(asc.map((r, i) => [r.id, i + 1]));
  const months = [...new Set(asc.map(r => r.req_date.slice(0, 7)))];
  state.supMonth ??= state.data.today.slice(0, 7);
  const inMonth = asc.filter(r => !state.supMonth || r.req_date.startsWith(state.supMonth));
  state.supStatus ??= "";
  const list = inMonth.filter(r => !state.supStatus || r.status === state.supStatus).reverse();
  const total = list.reduce((t, r) => t + r.price * r.qty, 0);
  const admin = state.user.admin;
  const chip = (v, l) => `<button data-sst="${v}" class="${state.supStatus === v ? "on" : ""}">${l} ${v ? inMonth.filter(r => r.status === v).length : inMonth.length}</button>`;
  $("#page-supply").innerHTML = `
    <div class="toolbar">
      <select id="supMonth"><option value="">전체 기간</option>
        ${[...new Set([state.data.today.slice(0, 7), ...months])].sort().reverse().map(m =>
          `<option value="${m}" ${m === state.supMonth ? "selected" : ""}>${m.replace("-", "년 ")}월</option>`).join("")}</select>
      <div class="seg">${chip("", "전체")}${SUP_STATUS.map(x => chip(x, x)).join("")}</div>
      <span class="muted">${list.length}건 · 합계 <b class="num-t">${won(total)}원</b></span>
      <button class="btn-sec" style="margin-left:auto" id="btnSupXlsx" ${list.length ? "" : "disabled"}>엑셀 다운로드</button>
      <button class="btn-pri" id="btnNewSup">+ 신청</button>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th class="num">구분</th><th>상태</th><th class="ctr">확인</th><th>신청일</th><th>요청자</th><th>상품코드</th><th style="width:34%">상품명</th>
        <th class="num">회원가</th><th class="num">수량</th><th class="num">금액</th><th>상품 URL</th><th></th></tr></thead>
      <tbody>${list.length ? list.map(r => `<tr>
        <td class="num">${no.get(r.id)}</td>
        <td class="nowrap">${pill("sup-" + r.status, r.status)}</td>
        <td class="ctr" title="${r.confirmed_by ? esc(`${r.confirmed_by} 확인 · ${fmtDT(r.confirmed_at)}`) : "확인 전"}">
          <input type="checkbox" class="sup-chk" data-supchk="${r.id}" ${r.status !== "신청" ? "checked" : ""} ${admin && r.status !== "완료" ? "" : "disabled"} aria-label="확인"></td>
        <td class="nowrap">${esc(r.req_date.replaceAll("-", "."))}</td>
        <td>${who(r.requester)}</td>
        <td class="nowrap small">${esc(r.code)}</td>
        <td>${esc(r.name)}</td>
        <td class="num nowrap">${won(r.price)}</td>
        <td class="num">${won(r.qty)}</td>
        <td class="num nowrap"><b>${won(r.price * r.qty)}</b></td>
        <td class="nowrap">${safeUrl(r.url) ? `<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">상품 보기</a>` : ""}</td>
        <td class="nowrap">${canEdit(r) ? `<button class="btn-sm" data-supedit="${r.id}">수정</button>` : ""}</td>
      </tr>`).join("") : `<tr><td colspan="12" class="empty">신청 내역이 없습니다.</td></tr>`}</tbody>
    </table></div></div>`;
  $("#supMonth").onchange = ev => { state.supMonth = ev.target.value; renderSupply(); };
  $("#page-supply").querySelectorAll("[data-sst]").forEach(b => b.onclick = () => { state.supStatus = b.dataset.sst; renderSupply(); });
  // 확인 체크(관리자): 체크 = 확인, 해제 = 신청으로 되돌림. 확인한 사람·시각은 DB가 기록한다.
  $("#page-supply").querySelectorAll("[data-supchk]").forEach(c => c.onchange = async () => {
    c.disabled = true;
    try {
      await must(sb.from("hr_supply").update({ status: c.checked ? "확인" : "신청" }).eq("id", Number(c.dataset.supchk)));
      await load();
    } catch (err) { alert(err.message || err); c.checked = !c.checked; c.disabled = false; }
  });
  $("#btnNewSup").onclick = () => openSupply(null);
  $("#page-supply").querySelectorAll("[data-supedit]").forEach(b => b.onclick = () =>
    openSupply(state.data.supply.find(r => r.id === Number(b.dataset.supedit))));
  $("#btnSupXlsx").onclick = async ev => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await downloadXlsx(`사무용품_신청대장_${state.supMonth || "전체"}.xlsx`, "신청대장",
        ["구분", "상태", "확인자", "신청일", "요청자", "상품코드", "상품명", "회원가", "수량", "금액", "상품 URL"],
        [...list].reverse().map(r => [no.get(r.id), r.status, r.confirmed_by || "", r.req_date.replaceAll("-", "."), r.requester, r.code, r.name,
          r.price, r.qty, r.price * r.qty, r.url]));
    } catch (err) { alert(`엑셀 파일을 만들지 못했습니다. (${err.message || err})`); }
    btn.disabled = false;
  };
}
function openSupply(r) {
  openForm({
    title: r ? "사무용품 신청 수정" : "사무용품 신청",
    data: r || { req_date: state.data.today, qty: 1 },
    fields: [
      [{ name: "req_date", label: "신청일", type: "date", required: true }, whoField("requester", "요청자", r?.requester)],
      [{ name: "code", label: "상품코드", placeholder: "예: D19201" }, { name: "url", label: "상품 URL", type: "url", placeholder: "https://…" }],
      { name: "name", label: "상품명", required: true, placeholder: "예: 드림오피스 리갈패드 A4 노랑 40매 210x297mm" },
      [{ name: "price", label: "회원가(원)", type: "number", required: true }, { name: "qty", label: "수량", type: "number", required: true }],
      ...(state.user.admin ? [{ name: "status", label: "상태", type: "select", options: SUP_STATUS, value: "신청" }]
        : [{ type: "note", help: "상태(신청 → 확인 → 완료)는 관리자가 바꿉니다." }]),
    ],
    onSave: v => {
      const price = Number(String(v.price).replace(/[^\d]/g, "")), qty = Number(v.qty);
      if (!Number.isInteger(qty) || qty < 1) throw new Error("수량은 1 이상의 정수로 적어 주세요.");
      if (v.url && !safeUrl(v.url)) throw new Error("상품 URL은 http:// 또는 https://로 시작해야 합니다.");
      const row = { req_date: v.req_date, requester: v.requester, code: v.code, name: v.name, price, qty, url: v.url,
        ...(state.user.admin ? { status: v.status } : {}) };
      return r ? must(sb.from("hr_supply").update(row).eq("id", r.id)) : must(sb.from("hr_supply").insert(row));
    },
    onDelete: r && canEdit(r) && (() => must(sb.from("hr_supply").delete().eq("id", r.id))),
  });
}

/* ------------------------------------------------------------ 관리자 › 사용 로그 */
// 접속·화면·반영은 앱이 hr_log()로, 추가·수정·삭제는 DB 트리거가 남긴다. 읽기는 log_viewer(김미정)만(DB 규칙).
function logUse(kind, target, detail) {
  sb.rpc("hr_log", { p_kind: kind, p_target: target || "", p_detail: detail || "" }).then(() => {}, () => {});
}
const LOG_KINDS = ["접속", "화면", "추가", "수정", "삭제", "반영"];
const LOG_FIELD = { title: "제목", name: "이름", status: "상태", kind: "구분", note: "메모", start_date: "시작일", end_date: "종료일",
  body: "내용", important: "중요", progress: "진행", plan: "계획", key: "핵심업무", author: "작성자", reviewed: "팀장 검토",
  memo: "메모", assignee: "검토자", draft: "초안", draft_review: "검토본", qty: "수량", price: "회원가", requester: "요청자",
  purpose: "용도", start_at: "사용시작", end_at: "사용종료", hidden: "숨김", content: "내용", due: "마감", data: "표 내용", lead_note: "팀장 의견", size: "크기", uploader: "올린 사람",
  assignees: "담당", order_date: "요청일", done: "완료일", result: "결과" };
async function renderAdmLog() {
  const el = $("#page-admlog");
  const f = (state.logFilter ??= { days: 7, who: "", kind: "" });
  el.innerHTML = `<div class="card empty">불러오는 중…</div>`;
  let q = sb.from("hr_user_log").select("*").order("at", { ascending: false }).limit(3000);
  if (f.days) q = q.gte("at", new Date(Date.now() - f.days * 864e5).toISOString());
  let rows;
  try { rows = await must(q); } catch (err) { el.innerHTML = `<div class="card empty">로그를 불러오지 못했습니다. (${esc(err.message || err)})</div>`; return; }
  const people = ownerOrder(new Set(rows.map(r => r.name).filter(Boolean)));
  const list = rows.filter(r => (!f.who || r.name === f.who) && (!f.kind || r.kind === f.kind));
  const seg = (key, vals) => vals.map(([v, l]) => `<button data-lf="${key}" data-v="${v}" class="${String(f[key]) === String(v) ? "on" : ""}">${l}</button>`).join("");
  const stamp = ts => { const k = new Date(Date.parse(ts) + 9 * 3600e3).toISOString(); return `${k.slice(5, 10).replace("-", ".")} ${k.slice(11, 16)}`; };
  // 팀원별: 마지막 접속, 접속 수, 변경(추가·수정·삭제) 수
  const byWho = state.data.members.map(m => {
    const mine = rows.filter(r => r.name === m.name);
    const last = mine.find(r => r.kind === "접속");
    return { name: m.name, last: last ? stamp(last.at) : "", visits: mine.filter(r => r.kind === "접속").length,
      edits: mine.filter(r => ["추가", "수정", "삭제", "반영"].includes(r.kind)).length };
  });
  const changed = r => r.kind === "수정" && r.data ? `<div class="small muted">바뀐 칸: ${esc(Object.keys(r.data).map(k => LOG_FIELD[k] || k).join(", "))}</div>` : "";
  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">${seg("days", [[1, "오늘"], [7, "7일"], [30, "30일"], [0, "전체"]])}</div>
      <select id="logWho"><option value="">전체 사용자</option>${people.map(n => `<option ${n === f.who ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <div class="seg">${seg("kind", [["", "전체"], ...LOG_KINDS.map(k => [k, k])])}</div>
      <span class="muted small">${list.length}건${rows.length >= 3000 ? " (최근 3,000건까지)" : ""}</span>
      <button class="btn-sec" style="margin-left:auto" id="btnLogXlsx" ${list.length ? "" : "disabled"}>엑셀 다운로드</button>
    </div>
    <div class="grid g-65">
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>시각</th><th>사용자</th><th>구분</th><th>대상</th><th style="width:45%">내용</th></tr></thead>
        <tbody>${list.length ? list.slice(0, 500).map(r => `<tr>
          <td class="nowrap small">${stamp(r.at)}</td>
          <td class="nowrap">${r.name ? who(r.name) : `<span class="muted">${esc(r.email || "-")}</span>`}</td>
          <td class="nowrap">${pill("lg-" + r.kind, r.kind)}</td>
          <td class="nowrap small">${esc(r.target)}</td>
          <td class="small">${esc(r.detail)}${changed(r)}</td></tr>`).join("")
          : `<tr><td colspan="5" class="empty">기록이 없습니다.</td></tr>`}</tbody>
      </table></div>${list.length > 500 ? `<p class="small muted" style="margin:8px 0 0">화면에는 최근 500건만 보입니다. 전체는 엑셀로 받으세요.</p>` : ""}</div>
      <div class="card"><div class="card-h"><h2>팀원별 사용</h2><span class="sub">${f.days ? (f.days === 1 ? "오늘" : `최근 ${f.days}일`) : "전체 기간"}</span></div>
        <div class="table-wrap"><table>
          <thead><tr><th>팀원</th><th>마지막 접속</th><th class="num">접속</th><th class="num">변경</th></tr></thead>
          <tbody>${byWho.map(x => `<tr><td>${who(x.name)}</td><td class="nowrap small">${x.last || `<span class="muted">없음</span>`}</td>
            <td class="num">${x.visits}</td><td class="num">${x.edits}</td></tr>`).join("")}</tbody>
        </table></div></div>
    </div>`;
  el.querySelectorAll("[data-lf]").forEach(b => b.onclick = () => {
    const k = b.dataset.lf; f[k] = k === "days" ? Number(b.dataset.v) : b.dataset.v;
    renderAdmLog();
  });
  $("#logWho").onchange = ev => { f.who = ev.target.value; renderAdmLog(); };
  $("#btnLogXlsx").onclick = async ev => {
    const btn = ev.currentTarget; btn.disabled = true;
    try {
      await downloadXlsx(`HR앱_사용로그_${state.data.today}.xlsx`, "사용로그", ["시각", "사용자", "이메일", "구분", "대상", "내용", "바뀐 칸(전→후)"],
        list.map(r => [stamp(r.at), r.name || "", r.email || "", r.kind, r.target, r.detail,
          r.kind === "수정" && r.data ? Object.entries(r.data).map(([k, [a, b]]) => `${LOG_FIELD[k] || k}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`).join(" / ").slice(0, 2000) : ""]));
    } catch (err) { alert(`엑셀 파일을 만들지 못했습니다. (${err.message || err})`); }
    btn.disabled = false;
  };
}

/* ------------------------------------------------------------ leave (복무관리) */
function renderLeave() {
  const el = $("#page-leave");
  const tabs = `<div class="tabs">
    ${[["list", "근태 등록"], ["cal", "근무 현황"]].map(([k, t]) =>
      `<button data-tab="${k}" class="${state.leaveTab === k ? "active" : ""}">${t}</button>`).join("")}</div>`;
  const body = ({ list: leaveList, cal: leaveCalendar }[state.leaveTab] || leaveList)();
  el.innerHTML = tabs + body;
  el.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.leaveTab = b.dataset.tab; renderLeave(); });
  bindLeave(el);
}

function leaveList() {
  const d = state.data, f = state.leaveFilter;
  const names = d.members.map(m => m.name);
  const cats = [...new Set(d.entries.map(e => e.category))];
  const months = [...new Set(d.entries.flatMap(e => [e.start.slice(0, 7), e.end.slice(0, 7)]))].sort();
  const list = d.entries.filter(e =>
    (!f.name || e.name === f.name) &&
    (!f.category || e.category === f.category) &&
    (!f.month || e.start.slice(0, 7) <= f.month && f.month <= e.end.slice(0, 7)) &&
    (f.period === "all" || entryStatus(e) === f.period)
  ).sort((a, b) => b.start.localeCompare(a.start) || b.id - a.id);
  const sum = list.reduce((s, e) => s + e.deduct, 0);
  const sel = (id, all, opts, cur, lbl = x => x) => `<select id="${id}"><option value="">${all}</option>${opts.map(o => `<option value="${esc(o)}" ${o === cur ? "selected" : ""}>${esc(lbl(o))}</option>`).join("")}</select>`;
  return `
    <div class="toolbar">
      ${sel("fName", "전체 팀원", names, f.name)}
      ${sel("fCat", "전체 유형", cats, f.category)}
      ${sel("fMonth", "전체 월", months, f.month, m => `${Number(m.slice(5))}월`)}
      <div class="seg">${["all", "예정", "진행중", "완료"].map(p => `<button data-period="${p}" class="${f.period === p ? "on" : ""}">${p === "all" ? "전체" : p}</button>`).join("")}</div>
      <span class="muted small" style="margin-left:auto">${list.length}건 · 연차 차감 합계 ${fmtDays(sum)}</span>
      <button class="btn-pri" id="btnNewLeave">+ 근태 등록</button>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>상태</th><th>이름</th><th>유형</th><th>기간</th><th class="num">근무일</th><th class="num">연차 차감</th><th>구분(원문)</th><th>비고</th><th></th></tr></thead>
      <tbody>${list.map(e => `<tr>
        <td>${pill("s-" + entryStatus(e), entryStatus(e))}</td>
        <td>${who(e.name)}${webTag(e)}</td>
        <td>${pill("t-" + e.category, e.category)}${e.trip && !["출장", "외부활동"].includes(e.category) ? " " + pill("t-외부활동", "외부") : ""}</td>
        <td>${fmtPeriod(e)}</td>
        <td class="num">${e.workdays}일</td>
        <td class="num">${e.deduct ? fmtDays(e.deduct) : "-"}</td>
        <td class="small">${esc(e.label)}</td>
        <td class="small muted">${esc(e.note)}</td>
        <td>${canEditLeave(e) ? `<button class="btn-sm" data-ledit="${e.id}">수정</button>` : ""}</td>
      </tr>`).join("") || `<tr><td colspan="9" class="empty">조건에 맞는 내역이 없습니다.</td></tr>`}</tbody>
    </table></div></div>`;
}

// inCard: 대시보드처럼 이미 카드 안에 넣을 때 바깥 카드를 생략한다.
function leaveCalendar(inCard = false) {
  const d = state.data;
  const [y, m] = state.calMonth.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const cur = new Date(start); cur.setDate(start.getDate() + i);
    const s = iso(cur);
    if (i >= 35 && cur.getMonth() !== m - 1) break;
    const evs = d.entries.filter(e => e.start <= s && s <= e.end && !isOffDay(s));
    const cls = ["day", cur.getMonth() !== m - 1 && "out", cur.getDay() === 0 && "sun", cur.getDay() === 6 && "sat", d.holidays[s] && "hol", s === d.today && "today"].filter(Boolean).join(" ");
    cells += `<div class="${cls}"><div class="dn">${cur.getDate()}</div>
      ${d.holidays[s] ? `<div class="hn">${esc(d.holidays[s])}</div>` : ""}
      ${evs.map(e => `<div class="ev t-${esc(e.category)}" title="${esc(e.name + " · " + e.label)}">${esc(e.name)} ${esc(e.category === "시간단위" ? "시간" : e.category)}</div>`).join("")}
    </div>`;
  }
  const grid = `<div class="cal">${DOW.map(x => `<div class="dow">${x}</div>`).join("")}${cells}</div>`;
  return `
    <div class="toolbar">
      <button class="btn-sec" data-cal="-1" aria-label="이전 달">${ICON.prev}</button>
      <b style="font-size:16px;min-width:110px;text-align:center">${y}년 ${m}월</b>
      <button class="btn-sec" data-cal="1" aria-label="다음 달">${ICON.next}</button>
      <button class="btn-sec" data-cal="0">이번 달</button>
      <div class="legend" style="margin-left:auto">
        ${["연차", "오전반차", "오후반차", "시간단위", "공가"].map(c => `<span class="t-${c}" style="--c:currentColor;background:none">${c}</span>`).join("")}
      </div>
    </div>
    ${inCard ? grid : `<div class="card" style="padding:0">${grid}</div>`}`;
}

// 팀 일정 메뉴: 팀 일정 전용 달력 — 일정을 누르면 수정, 날짜 칸의 빈 곳을 누르면 그날 일정 추가
function renderEvents() {
  const el = $("#page-events");
  el.innerHTML = `<div class="card">${teamCalendar()}</div>`;
  bindCalendar(el, renderEvents);
}
function teamCalendar() {
  const d = state.data;
  if (!state.teamMonth) state.teamMonth = d.today.slice(0, 7);
  const [y, m] = state.teamMonth.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const cur = new Date(start); cur.setDate(start.getDate() + i);
    const s = iso(cur);
    if (i >= 35 && cur.getMonth() !== m - 1) break;
    const team = d.events.filter(e => e.start_date <= s && s <= e.end_date);
    const cls = ["day", cur.getMonth() !== m - 1 && "out", cur.getDay() === 0 && "sun", cur.getDay() === 6 && "sat", d.holidays[s] && "hol", s === d.today && "today"].filter(Boolean).join(" ");
    cells += `<div class="${cls}" data-day="${s}" title="눌러서 ${esc(fmtDate(s))} 팀 일정 추가"><div class="dn">${cur.getDate()}</div>
      ${d.holidays[s] ? `<div class="hn">${esc(d.holidays[s])}</div>` : ""}
      ${team.map(e => `<div class="ev team" data-event="${e.id}" title="${esc(e.title + (e.note ? " · " + e.note : ""))} (눌러서 수정)">${esc(e.title)}</div>`).join("")}
    </div>`;
  }
  return `
    <div class="card-h"><h2>팀 일정</h2>
      <div class="right datenav">
        <button data-tcal="-1" aria-label="이전 달">${ICON.prev}</button><b class="tc-m">${y}년 ${m}월</b><button data-tcal="1" aria-label="다음 달">${ICON.next}</button>
        <button data-tcal="0">이번 달</button>
      </div>
      <button class="btn-pri" data-event-new>+ 팀 일정</button></div>
    <div class="cal team-cal">${DOW.map(x => `<div class="dow">${x}</div>`).join("")}${cells}</div>`;
}

function bindCalendar(el, rerender) {
  // 팀 일정(대시보드 팀 일정 달력·목록): 일정을 누르면 수정, 팀 일정 달력의 빈 칸을 누르면 그날 일정 추가
  el.querySelectorAll("[data-event]").forEach(x => x.onclick = ev => {
    ev.stopPropagation();
    openEvent(state.data.events.find(e => e.id === Number(x.dataset.event)));
  });
  el.querySelectorAll(".team-cal [data-day]").forEach(x => x.onclick = () => openEvent(null, x.dataset.day));
  el.querySelectorAll("[data-event-new]").forEach(b => b.onclick = () => openEvent(null, state.data.today));
  const move = (key, n) => {
    if (!n) state[key] = state.data.today.slice(0, 7);
    else {
      const [y, m] = (state[key] || state.data.today.slice(0, 7)).split("-").map(Number);
      state[key] = iso(new Date(y, m - 1 + n, 1)).slice(0, 7);
    }
    rerender();
  };
  el.querySelectorAll("[data-cal]").forEach(b => b.onclick = () => move("calMonth", Number(b.dataset.cal)));
  el.querySelectorAll("[data-tcal]").forEach(b => b.onclick = () => move("teamMonth", Number(b.dataset.tcal)));
}

function bindLeave(el) {
  const f = state.leaveFilter;
  const on = (id, key) => { const x = $("#" + id); if (x) x.onchange = () => { f[key] = x.value; renderLeave(); }; };
  on("fName", "name"); on("fCat", "category"); on("fMonth", "month");
  el.querySelectorAll("[data-period]").forEach(b => b.onclick = () => { f.period = b.dataset.period; renderLeave(); });
  bindCalendar(el, renderLeave);
  const nl = $("#btnNewLeave"); if (nl) nl.onclick = () => openLeave(null);
  el.querySelectorAll("[data-ledit]").forEach(b => b.onclick = () => openLeave(state.data.entries.find(e => e.id === Number(b.dataset.ledit))));
}

// 평가팀 주요 일정: 팀원 누구나 추가·수정, 삭제는 작성자·관리자
function openEvent(e, day) {
  openForm({
    title: e ? "팀 일정 수정" : "팀 일정 추가",
    data: e ? { title: e.title, start: e.start_date, end: e.end_date, note: e.note } : { start: day, end: day },
    fields: [
      { name: "title", label: "일정", required: true, placeholder: "예: 성과평가 위원회, 중기부 보고" },
      [{ name: "start", label: "시작일", type: "date", required: true }, { name: "end", label: "종료일", type: "date", required: true }],
      { name: "note", label: "메모 (시간·장소 등)" },
    ],
    onSave: v => {
      if (v.end < v.start) throw new Error("종료일이 시작일보다 빠릅니다.");
      const row = { title: v.title, start_date: v.start, end_date: v.end, note: v.note };
      return e ? must(sb.from("hr_events").update(row).eq("id", e.id)) : must(sb.from("hr_events").insert(row));
    },
    onDelete: e && canEdit(e) && (() => must(sb.from("hr_events").delete().eq("id", e.id))),
  });
}

const LEAVE_KINDS = ["연차", "오전반차", "오후반차", "시간단위휴가", "공가", "출장", "대외활동"];
// 웹 근태는 작성자·관리자, 엑셀 근태는 본인·관리자가 고칠 수 있다(DB 규칙: 본인 이름이나 관리자만 입력).
function canEditLeave(e) {
  return e.web ? canEdit(e) : !!state.user && (state.user.admin || e.name === state.user.name);
}
// replaces 칸이 아직 DB에 없으면(supabase/2026-11-04_leave_override.sql 미적용) 알아보기 쉬운 말로 바꾼다
async function leaveWrite(q) {
  try { return await must(q); } catch (err) {
    if (/replaces|hidden/.test(err.message)) throw new Error("엑셀 근태를 웹에서 고치는 기능이 아직 DB에 준비되지 않았습니다. 관리자에게 알려 주세요. (supabase/2026-11-04_leave_override.sql)");
    throw err;
  }
}
function openLeave(e) {
  const fromExcel = e && !e.web;
  // '시간단위휴가(10:00~14:00)' → 구분 + 괄호 안 내용 (엑셀 근태는 구분 원문 = label)
  // 여러 구분이 쉼표로 붙은 원문('시간단위휴가(..), 대외활동(..)')은 나누지 않고 그대로 '시간·사유' 칸에 둔다
  const raw = (fromExcel ? e.label : e?.kind) || "";
  const m = raw.includes(",") ? [] : raw.match(/^([^(]+?)\s*(?:\((.*)\))?$/) || [];
  const kind = LEAVE_KINDS.includes(m[1]) ? m[1] : (e ? "" : "연차");
  openForm({
    title: e ? `근태 수정${fromExcel ? " (엑셀 기록)" : ""}` : "근태 등록",
    data: e ? { name: e.name, start: e.start, end: e.end, kind, detail: kind ? m[2] || "" : raw, note: e.note }
      : { start: state.data.today, end: state.data.today, kind },
    fields: [
      whoField("name", "이름", e?.name),
      [{ name: "start", label: "시작일", type: "date", required: true }, { name: "end", label: "종료일", type: "date", required: true }],
      [{ name: "kind", label: "구분", type: "select", options: kind || !e ? LEAVE_KINDS : ["", ...LEAVE_KINDS] },
       { name: "detail", label: "시간·사유 (괄호 안)", placeholder: "예: 10:00~14:00, 건강검진" }],
      { name: "note", label: "비고" },
      ...(fromExcel ? [{ type: "note", help: "엑셀에서 온 기록입니다. 저장하거나 삭제하면 엑셀 파일은 그대로 두고 웹 기록이 이 줄을 대신합니다." }] : []),
    ],
    onSave: v => {
      if (v.end < v.start) throw new Error("종료일이 시작일보다 빠릅니다.");
      if (v.kind === "시간단위휴가" && !TIME_RE.test(v.detail)) throw new Error("시간단위휴가는 시간을 10:00~14:00 형식으로 입력하세요.");
      const row = { name: v.name, start_date: v.start, end_date: v.end, kind: v.kind ? v.kind + (v.detail ? `(${v.detail})` : "") : v.detail, note: v.note };
      if (!row.kind) throw new Error("구분을 선택하세요.");
      if (fromExcel) return leaveWrite(sb.from("hr_leave").insert({ ...row, replaces: leaveKey(e) }));
      return e ? must(sb.from("hr_leave").update(row).eq("id", e.wid)) : must(sb.from("hr_leave").insert(row));
    },
    // 엑셀 근태 삭제 = 숨김 기록 추가. 엑셀 줄을 대신하던 웹 기록은 지우지 않고 숨긴다(지우면 엑셀 줄이 다시 보이므로).
    onDelete: e && (() => fromExcel
      ? leaveWrite(sb.from("hr_leave").insert({ name: e.name, start_date: e.start, end_date: e.end, kind: e.label, note: e.note, replaces: leaveKey(e), hidden: true }))
      : e.replaces ? leaveWrite(sb.from("hr_leave").update({ hidden: true }).eq("id", e.wid))
      : must(sb.from("hr_leave").delete().eq("id", e.wid))),
  });
}

/* ------------------------------------------------------------ 업무분장 */
// 행 = 담당자(팀원 명단 순서), 열 = 업무영역 4개로 고정. 칸 내용만 웹에서 입력한다(hr_duty 한 장: {cols, rows}).
// 보기는 팀원 모두, 수정은 관리자만(DB 규칙으로도 막힘). 편집 중 엑셀에서 복사한 범위를 붙여넣으면 누른 칸부터 채운다.
const DUTY_AREAS = ["성과평가", "사전협의", "현황조사", "만족도조사"];
// 저장본을 담당자 이름으로 찾아 [이름, 영역1..4] 행으로 맞춘다(명단에 새로 들어온 사람은 빈 행)
function dutySheet() {
  const d = state.data.duty?.data, saved = new Map();
  if (d?.rows) {
    const idx = DUTY_AREAS.map(a => (d.cols || []).indexOf(a));
    d.rows.forEach(r => saved.set(r[0], idx.map(i => (i > 0 ? r[i] : "") || "")));
  }
  return state.data.members.map(m => [m.name, ...(saved.get(m.name) || DUTY_AREAS.map(() => ""))]);
}
// 엑셀 복사 형식(탭·줄바꿈, 큰따옴표로 감싼 여러 줄 칸)을 2차원 배열로
function parseTsv(text) {
  const rows = [[]];
  let cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === "\t") { rows[rows.length - 1].push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      rows[rows.length - 1].push(cell); cell = ""; rows.push([]);
    } else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  while (rows.length && rows[rows.length - 1].every(c => c === "")) rows.pop();
  return rows;
}

function renderDuty() {
  const el = $("#page-duty");
  const admin = !!state.user?.admin;
  const draft = state.dutyDraft;  // 편집 중이면 작업본(행마다 [이름, 영역1..4])
  const rows = draft || dutySheet();
  const meta = state.data.duty ? `최종 수정 ${esc((state.data.duty.updated_at || "").slice(0, 16).replace("T", " "))} · ${esc(state.data.duty.updated_by || "")}` : "아직 저장된 업무분장이 없습니다";
  const pos = Object.fromEntries(state.data.members.map(m => [m.name, m.position || ""]));
  const cellView = v => esc(v || "").replace(/\n/g, "<br>");
  const cellEdit = (v, r, c) => `<div class="dc" contenteditable="true" data-r="${r}" data-c="${c}">${cellView(v)}</div>`;
  // 보기 화면: 칸 안의 줄마다 한 항목(앞의 -, ·, • 같은 글머리는 떼고 점으로 통일), 빈 칸은 흐린 대시. '실무 총괄'은 굵게
  const cellList = v => {
    const items = String(v || "").split("\n").map(s => s.replace(/^\s*[-·•*▪◦○●]\s*/, "").trim()).filter(Boolean);
    return items.length ? `<ul class="duty-list">${items.map(s => `<li${/실무\s*총괄/.test(s) ? ' class="lead"' : ""}>${esc(s)}</li>`).join("")}</ul>` : `<span class="duty-none">—</span>`;
  };
  const count = j => rows.filter(r => (r[j + 1] || "").trim()).length;

  el.innerHTML = `
    <div class="toolbar">
      <span class="muted small">${meta}</span>
      ${draft ? `
        <button class="btn-sec" data-duty="cancel" style="margin-left:auto">취소</button>
        <button class="btn-pri" data-duty="save">저장</button>`
      : admin ? `<button class="btn-pri" data-duty="edit" style="margin-left:auto">편집</button>`
      : `<span class="small muted" style="margin-left:auto">수정은 관리자만 할 수 있습니다</span>`}
    </div>
    ${draft ? `<p class="small muted" style="margin:0 0 10px">칸을 눌러 바로 입력하세요(줄바꿈 Enter). 엑셀에서 범위를 복사해 칸에 붙여넣으면 그 칸부터 채워집니다. 담당자는 팀원 명단에서 자동으로 채워집니다.</p>` : ""}
    <div class="card duty-card"><div class="table-wrap"><table class="duty-table ${draft ? "editing" : ""}">
      <thead><tr><th class="who-h">담당자</th>${DUTY_AREAS.map((a, j) => `<th class="area a${j}"><span class="area-name">${a}</span><span class="area-n">${count(j)}명</span></th>`).join("")}</tr></thead>
      <tbody>${rows.map((row, r) => `<tr><th class="who">${avatar(row[0], "lg")}<span class="who-t"><b>${esc(row[0])}</b>${pos[row[0]] ? `<small>${esc(pos[row[0]])}</small>` : ""}</span></th>${DUTY_AREAS.map((_, j) => `<td class="a${j}">${draft ? cellEdit(row[j + 1], r, j + 1) : cellList(row[j + 1])}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${DUTY_AREAS.length + 1}" class="empty">팀원 명단이 없습니다.</td></tr>`}</tbody>
    </table></div></div>`;

  // 화면의 입력값을 작업본에 옮긴다(붙여넣기·저장 전)
  const readDom = () => el.querySelectorAll(".dc").forEach(d => { draft[+d.dataset.r][+d.dataset.c] = d.innerText.replace(/\n$/, ""); });
  const act = {
    edit: () => { state.dutyDraft = dutySheet(); },
    cancel: () => { if (confirm("편집한 내용을 버릴까요?")) state.dutyDraft = null; },
    save: async () => {
      readDom();
      const data = { cols: ["담당자", ...DUTY_AREAS], rows: draft };
      try {
        await must(sb.from("hr_duty").upsert({ id: 1, data, updated_by: state.user.email }));
        state.dutyDraft = null;
        await load();
      } catch (err) { alert(err.message || err); }
      return true;
    },
  };
  el.querySelectorAll("[data-duty]").forEach(b => b.onclick = async () => { if (!(await act[b.dataset.duty]())) renderDuty(); });
  if (!draft) return;
  el.querySelector("table").addEventListener("paste", ev => {
    const cell = ev.target.closest?.(".dc");
    const text = ev.clipboardData.getData("text/plain");
    if (!cell || !/[\t\n]/.test(text.replace(/\n$/, ""))) return;  // 한 칸짜리 글은 그대로 붙여넣기
    ev.preventDefault();
    readDom();
    const r0 = +cell.dataset.r, c0 = +cell.dataset.c;
    parseTsv(text).forEach((line, i) => line.forEach((v, j) => {
      const r = r0 + i, c = c0 + j;
      if (r < draft.length && c <= DUTY_AREAS.length) draft[r][c] = v;  // 표 밖으로 넘치는 부분은 버린다
    }));
    renderDuty();
  });
}

/* ------------------------------------------------------------ 협의검토 */
// 협의번호~접수완료는 SIMS(매일 09:30), 초안·검토본·수정본·최종(팀장)은 원드라이브 ①~④ 폴더에 처음 올라온 날(올라오면 바로 반영).
// 검토자·초안·검토본·메모는 웹에서 덮어쓸 수 있다.
const REVIEW_EDIT = ["assignee", "draft", "draft_review", "memo"];
const REVIEW_OPEN = ["접수완료", "검토진행", "재협의대기", "재협의진행"];  // 접수완료 후 아직 끝나지 않은 단계
const REVIEW_ACTIVE = ["접수대기", ...REVIEW_OPEN];  // '진행 중' 보기 = 접수대기 포함, 아직 끝나지 않은 건
const RV_COLS = [
  ["no", "협의번호"], ["assignee", "검토자"], ["kind", "구분"], ["agency", "기관"], ["field", "분야"], ["name", "사업명"],
  ["state", "진행상태"], ["received", "접수"], ["accepted", "접수완료"],
  ["draft", "초안"], ["draft_review", "검토본"], ["revised", "수정본"], ["final", "최종(팀장)"], ["memo", "메모"],
];
const RV_NUM = new Set(["age", "wait_days"]);

function renderReviews() {
  const el = $("#page-reviews");
  if (!$("#rvBody", el)) el.innerHTML = `<div id="rvBody"></div>`;
  renderReviewList();
}

// 경과일: 접수완료일부터 오늘까지(진행 중인 건만). 대시보드와 같이 30일 이상 주황, 60일 이상 빨강.
function rvAge(r) {
  return REVIEW_OPEN.includes(r.state) && r.accepted ? Math.round((parseIso(state.data.today) - parseIso(r.accepted)) / 864e5) : "";
}
function rvShortDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(2, 4)}.${s.slice(5, 7)}.${s.slice(8)}` : esc(s); }
function rvPill(s) {
  const cls = /원안동의|재협의완료/.test(s) ? "ok" : /권고/.test(s) ? "rec" : /반려/.test(s) ? "bad" : /대기/.test(s) ? "wait" : "warn";
  return `<span class="rvp ${cls}">${esc(s || "-")}</span>`;
}

function renderReviewList() {
  const { file, collected, rows } = state.data.reviews;
  const f = state.rvFilter;
  const el = $("#rvBody");
  if (!rows.length) {
    el.innerHTML = `<div class="card empty">협의건 일정표(config.json의 review_file: dash_cases_2026.csv)를 찾지 못했습니다.</div>`;
    return;
  }
  rows.forEach(r => (r.age = rvAge(r)));
  const q = f.q.trim().toLowerCase();
  // 구분·분야·검토자 거르개를 먼저 적용하고, 진행상태 칩의 건수는 그 결과로 센다(대시보드와 같은 기준)
  const base = rows.filter(r =>
    (!f.kind || r.kind === f.kind) && (!f.field || r.field === f.field) &&
    (!f.who || (f.who === "_none" ? !r.assignee : r.assignee === f.who)) &&
    (!q || [r.no, r.agency, r.name, r.memo].join("\n").toLowerCase().includes(q)));
  const stages = [...new Set(rows.map(r => r.state).filter(Boolean))].sort();
  // _nofinal = 진행 중인데 아직 최종(팀장) 폴더에 올라오지 않은 건 (기본 보기)
  const noFinal = r => REVIEW_OPEN.includes(r.state) && !r.final;
  const list = base.filter(r => !f.stage || (f.stage === "_nofinal" ? noFinal(r) : f.stage === "_open" ? REVIEW_ACTIVE.includes(r.state) : r.state === f.stage));
  const [sk, dir] = f.sort;
  list.sort((a, b) => {
    const x = a[sk], y = b[sk];
    // 접수완료가 빈 칸(접수대기)은 가장 최근 건으로 보고, 다른 날짜·글자 열의 빈 칸은 늘 맨 뒤로 보낸다
    if (sk === "accepted" && (x || "") === "" !== ((y || "") === "")) return ((x || "") === "" ? 1 : -1) * dir;
    if (!RV_NUM.has(sk) && (x || "") === "" !== ((y || "") === "")) return (x || "") === "" ? 1 : -1;
    const c = RV_NUM.has(sk) ? (x === "" ? -1e9 : +x) - (y === "" ? -1e9 : +y) : String(x).localeCompare(String(y), "ko");
    return c * dir || b.no.localeCompare(a.no);
  });
  const open = base.filter(r => REVIEW_OPEN.includes(r.state));
  const active = base.filter(r => REVIEW_ACTIVE.includes(r.state));
  const opts = (vals, cur) => vals.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("");
  const chip = (key, v, l) => `<button data-${key}="${esc(v)}" class="${f[key === "rk" ? "kind" : "stage"] === v ? "on" : ""}">${esc(l)}</button>`;
  const people = ownerOrder(new Set(rows.map(r => r.assignee).filter(Boolean)));
  const ovAttr = (r, k) => r.ov[k] ? ` class="ov" title="웹 입력 · ${esc(r.ovBy || "")} · ${esc((r.ovAt || "").slice(0, 10))}"` : "";
  const td = (r, k) => {
    if (k === "no") return `<td class="nowrap small">${esc(r.no)}</td>`;
    if (k === "assignee") return `<td class="nowrap"><span${ovAttr(r, k)}>${esc(r.assignee || "미배정")}</span></td>`;
    if (k === "kind" || k === "field") return `<td class="nowrap small">${esc(r[k])}</td>`;
    if (k === "agency") return `<td class="small">${esc(r.agency)}</td>`;
    if (k === "name") return `<td class="rv-name"><b>${esc(r.name)}</b>${r.type ? `<div class="pt-desc">${esc(r.type)}</div>` : ""}</td>`;
    if (k === "state") return `<td class="nowrap">${rvPill(r.state)}</td>`;
    if (k === "age") return `<td class="num nowrap ${r.age >= 60 ? "age-bad" : r.age >= 30 ? "age-warn" : ""}">${r.age === "" ? "" : r.age + "일"}</td>`;
    if (k === "wait_days") return `<td class="num nowrap small">${r.wait_days === "" ? "" : Math.round(+r.wait_days) + "일"}</td>`;
    if (k === "memo") return `<td class="small rv-memo"><span${ovAttr(r, k)}>${esc(r.memo)}</span>${r.memo && r.memo_date && !r.ov.memo ? `<small>${rvShortDate(r.memo_date)} 확인</small>` : ""}</td>`;
    const tip = k === "draft_review" && r.reviewer && !r.ov[k] ? ` title="검토본 담당: ${esc(r.reviewer)}"` : "";
    return `<td class="nowrap small"${tip}><span${ovAttr(r, k)}>${r[k] ? rvShortDate(r[k]) : ""}</span></td>`;
  };

  el.innerHTML = `
    <div class="stats" style="margin-bottom:16px">
      <div class="card stat"><div><div class="num">${base.length}</div><div class="lbl">협의건</div></div></div>
      <div class="card stat"><div><div class="num">${active.length}</div><div class="lbl">진행 중 (접수대기 ${active.length - open.length} 포함)</div></div></div>
      <div class="card stat"><div><div class="num">${open.filter(r => r.draft).length}/${open.length}</div><div class="lbl">진행 중 초안 작성</div></div></div>
      <div class="card stat"><div><div class="num">${open.filter(r => r.age >= 30).length}</div><div class="lbl">경과 30일 이상 (60일 이상 ${open.filter(r => r.age >= 60).length})</div></div></div>
    </div>
    <div class="toolbar">
      <div class="seg">${chip("rk", "", "전체")}${chip("rk", "중앙부처", "중앙부처")}${chip("rk", "지자체", "지자체")}</div>
      <select id="rvField"><option value="">전체 분야</option>${opts([...new Set(rows.map(r => r.field).filter(Boolean))].sort().map(x => [x, x]), f.field)}</select>
      <select id="rvWho"><option value="">전체 검토자</option>${opts([...people.map(p => [p, p]), ["_none", "미배정"]], f.who)}</select>
      <input id="rvQ" placeholder="사업명·부처·메모로 찾기" value="${esc(f.q)}" style="margin-left:auto;min-width:220px">
      <button class="btn-sec" id="btnRvXlsx" ${list.length ? "" : "disabled"} title="지금 걸러진 목록을 화면 순서대로 내려받습니다">엑셀 다운로드</button>
      <button class="btn-pri" id="btnRvSims" title="SIMS › 사전협의 목록에서 내려받은 엑셀로 진행상태·담당자·접수/검토완료·메모를 갱신합니다">SIMS 엑셀 반영</button>
      <input type="file" id="rvSimsFile" accept=".xlsx,.xls" hidden>
    </div>
    <div class="toolbar">
      <div class="seg wrap">${chip("rs", "_open", `진행 중 ${active.length}`)}${chip("rs", "", `전체 ${base.length}`)}${stages.map(s => chip("rs", s, `${s} ${base.filter(r => r.state === s).length}`)).join("")}${chip("rs", "_nofinal", `최종(팀장) 전 ${base.filter(noFinal).length}`)}</div>
      <span class="muted small" style="margin-left:auto">${list.length}건</span>
    </div>
    <div class="card"><div class="table-wrap rv-wrap"><table class="rvtable">
      <thead><tr>${RV_COLS.map(([k, l]) => `<th><button class="th-sort" data-sort="${k}">${l}${sk === k ? (dir > 0 ? " ▲" : " ▼") : ""}</button></th>`).join("")}<th></th></tr></thead>
      <tbody>${list.map(r => `<tr>${RV_COLS.map(([k]) => td(r, k)).join("")}<td><button class="btn-sm" data-rv="${esc(r.no)}">입력</button></td></tr>`).join("")
        || `<tr><td colspan="${RV_COLS.length + 1}" class="empty">조건에 맞는 협의건이 없습니다.</td></tr>`}</tbody>
    </table></div>
    <p class="small muted" style="margin:12px 0 0">수집 ${esc(collected)} · 진행상태·담당자·접수/검토완료·메모는 SIMS 목록 엑셀,
      초안~최종(팀장)은 원드라이브 ①~④ 폴더에 처음 올라온 날 · 경과일은 접수완료일부터 오늘까지(진행 중 건) · <span class="ov-key">파란 글씨</span>는 웹에서 입력한 값(수집값보다 우선)</p></div>`;

  el.querySelectorAll("[data-rk]").forEach(b => b.onclick = () => { f.kind = b.dataset.rk; renderReviewList(); });
  el.querySelectorAll("[data-rs]").forEach(b => b.onclick = () => { f.stage = b.dataset.rs; renderReviewList(); });
  $("#rvField").onchange = ev => { f.field = ev.target.value; renderReviewList(); };
  $("#rvWho").onchange = ev => { f.who = ev.target.value; renderReviewList(); };
  el.querySelectorAll("[data-sort]").forEach(b => b.onclick = () => {
    const k = b.dataset.sort;
    f.sort = [k, f.sort[0] === k ? -f.sort[1] : (RV_NUM.has(k) ? -1 : 1)];
    renderReviewList();
  });
  const rq = $("#rvQ");
  rq.oninput = () => {
    f.q = rq.value;
    const pos = rq.selectionStart;
    renderReviewList();
    const n = $("#rvQ"); n.focus(); n.setSelectionRange(pos, pos);
  };
  el.querySelectorAll("[data-rv]").forEach(b => b.onclick = () => openReview(rows.find(r => r.no === b.dataset.rv)));
  // 엑셀 다운로드: 화면에 보이는 목록(거르개·정렬 그대로) + 사업유형·경과일
  $("#btnRvXlsx").onclick = async ev => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    const cols = RV_COLS.flatMap(c => c[0] === "name" ? [c, ["type", "사업유형"]] : c[0] === "state" ? [c, ["age", "경과일"]] : [c]);
    try {
      await downloadXlsx(`협의검토_${state.data.today}.xlsx`, "협의검토", cols.map(c => c[1]),
        list.map(r => cols.map(([k]) => k === "assignee" ? r.assignee || "미배정" : r[k] ?? "")));
    } catch (err) { alert(`엑셀 파일을 만들지 못했습니다. (${err.message || err})`); }
    btn.disabled = false;
  };
  $("#btnRvSims").onclick = () => $("#rvSimsFile").click();
  $("#rvSimsFile").onchange = async ev => {
    const file = ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    try { await simsPreview(await readSimsExcel(file), file.name); }
    catch (err) { alert(`SIMS 엑셀을 반영하지 못했습니다.\n${err.message || err}`); }
  };
}

/* SIMS 사전협의 목록 엑셀(직접 내려받은 파일) → hr_sims_import(DB 함수)로 협의검토 갱신. PC 자동 수집을 대신한다.
   엑셀: 1행 제목 '사전협의_YYYYMMDD', 그 아래 머리글(협의번호·구분·신청기관명·신청유형·신청분야·세부/내역/내내역사업명·진행상태·검토담당자·접수완료·검토완료·메모) */
async function readSimsExcel(file) {
  const XLSX = await loadXlsx();
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
  const hi = aoa.slice(0, 6).findIndex(r => r.map(c => String(c).trim()).includes("협의번호"));
  if (hi < 0) throw new Error("머리글에 '협의번호'가 없습니다. SIMS › 사전협의 목록에서 내려받은 엑셀인지 확인하세요.");
  const head = aoa[hi].map(c => String(c).trim());
  const need = ["진행상태", "검토담당자", "접수완료", "검토완료", "메모"].filter(h => !head.includes(h));
  if (need.length) throw new Error(`엑셀에 ${need.join("·")} 열이 없습니다.`);
  const title = String(aoa[0]?.[0] || "");
  const ymd = (title.match(/(20\d{2})(\d{2})(\d{2})/) || file.name.match(/(20\d{2})(\d{2})(\d{2})/) || []).slice(1);
  const base = ymd.length ? ymd.join("-") : iso(new Date(file.lastModified));
  const now = new Date();
  const stamp = `${base} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const year = base.slice(0, 4);
  const md = v => { const s = String(v || "").trim(); return /^\d{2}-\d{2}$/.test(s) ? `${year}-${s}` : /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ""; };
  const items = aoa.slice(hi + 1).map(r => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? "").trim()])))
    .filter(x => x["협의번호"]).map(x => ({
      no: x["협의번호"].replace("_", "-"), state: x["진행상태"], who: x["검토담당자"] === "미배정" ? "" : x["검토담당자"],
      acc: md(x["접수완료"]), rev: md(x["검토완료"]), memo: x["메모"], kind: x["구분"] || "", agency: x["신청기관명"] || "",
      type: x["신청유형"] || "", field: x["신청분야"] || "", name: x["내내역사업명"] || x["내역사업명"] || x["세부사업명"] || "",
    }));
  if (!items.length) throw new Error("엑셀에서 협의건을 찾지 못했습니다.");
  return { items, stamp, title: title || file.name };
}

const SIMS_FIELD = { state: "진행상태", assignee: "검토담당자", accepted: "접수완료", reviewed: "검토완료", memo: "메모", new: "새 협의건" };
async function simsPreview({ items, stamp, title }, fileName) {
  const call = apply => sb.rpc("hr_sims_import", { p_items: items, p_file: fileName, p_stamp: stamp, p_apply: apply })
    .then(({ data, error }) => { if (error) throw new Error(error.message); return data; });
  const res = await call(false);
  const dlg = $("#formDialog");
  const cut = s => s.length > 80 ? s.slice(0, 80) + "…" : s;
  const rows = res.changes.map(c => `<tr><td class="small"><b class="nowrap">${esc(c.no)}</b><div class="pt-desc">${esc(c.name || "")}</div></td>
      <td class="nowrap small">${esc(SIMS_FIELD[c.field] || c.field)}</td>
      <td class="small">${c.field === "new" ? "" : `<span class="muted">${esc(cut(c.before || "(빈칸)"))}</span> → `}<b>${esc(cut(c.after || "(빈칸)"))}</b></td></tr>`).join("");
  const nNo = new Set(res.changes.map(c => c.no)).size;
  dlg.style.width = "min(820px, 92vw)";  // 이 창만 넓게. 닫으면 다른 입력 창의 기본 폭으로 되돌린다
  dlg.addEventListener("close", () => (dlg.style.width = ""), { once: true });
  dlg.innerHTML = `<form method="dialog" class="dlg">
    <h3>SIMS 엑셀 반영 — 미리보기</h3>
    <p class="small">${esc(title)} · 기준 ${esc(stamp)} · 엑셀 ${res.excel}건 / 현재 ${res.before}건</p>
    <p>${res.changes.length ? `<b>${nNo}건</b>이 바뀝니다(새 협의건 ${res.added}건 포함).` : "바뀌는 내용이 없습니다. 이미 최신입니다."}</p>
    ${rows ? `<div class="sims-wrap"><table class="sims-tbl"><thead><tr><th>협의건</th><th>항목</th><th>지금 → 바뀔 값</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
    <p class="small muted">접수완료·검토완료는 비어 있을 때만 채우고, 메모는 내용이 달라졌을 때만 바꿉니다. 반영 직전 상태는 자동으로 백업됩니다.</p>
    <div class="form-msg"></div>
    <div class="dlg-actions"><button value="cancel" class="btn-sec">닫기</button>
      ${res.changes.length ? `<button value="save" class="btn-pri">반영</button>` : ""}</div></form>`;
  const form = $("form", dlg);
  form.onsubmit = async ev => {
    if (ev.submitter?.value !== "save") return;
    ev.preventDefault();
    form.querySelectorAll("button").forEach(b => (b.disabled = true));
    try {
      const done = await call(true);
      dlg.close();
      logUse("반영", "협의검토", `SIMS 엑셀 ${fileName} · ${new Set(done.changes.map(c => c.no)).size}건 갱신 · 새 협의건 ${done.added}건`);
      await load();
      alert(`반영했습니다. ${new Set(done.changes.map(c => c.no)).size}건 갱신 (새 협의건 ${done.added}건).`);
    } catch (err) {
      $(".form-msg", form).textContent = err.message || String(err);
      form.querySelectorAll("button").forEach(b => (b.disabled = false));
    }
  };
  dlg.showModal();
}

function openReview(r) {
  const names = state.data.members.map(m => m.name);
  const was = k => ` · 수집값: ${r.xl[k] || "없음"}`;
  openForm({
    title: `${r.no} · ${r.name}`,
    data: { assignee: r.assignee, draft: r.draft, draft_review: r.draft_review, memo: r.memo },
    fields: [
      { name: "assignee", label: "검토자" + was("assignee"), type: "select",
        options: [["", "미배정"], ...[...new Set([...names, r.assignee, r.xl.assignee].filter(Boolean))].map(n => [n, n])] },
      [{ name: "draft", label: "초안 작성" + was("draft"), type: "date" }, { name: "draft_review", label: "검토본" + was("draft_review"), type: "date" }],
      { name: "memo", label: "메모", type: "textarea", rows: 3 },
    ],
    // 수집값과 같은 값은 저장하지 않아(null) 이후 수집값이 바뀌면 그대로 따라가게 한다
    onSave: v => {
      const row = { no: r.no, updated_by: state.user.email };
      REVIEW_EDIT.forEach(k => { row[k] = v[k] === (r.xl[k] || "") ? null : v[k]; });
      return must(sb.from("hr_review").upsert(row));
    },
    onDelete: Object.keys(r.ov).length ? (() => must(sb.from("hr_review").upsert(
      { no: r.no, updated_by: state.user.email, ...Object.fromEntries(REVIEW_EDIT.map(k => [k, null])) }))) : null,
    deleteLabel: "수집값으로 되돌리기",
  });
}

/* ------------------------------------------------------------ routing */
function route() {
  const [p, sub] = location.hash.replace("#", "").split("/");
  const before = state.page;
  state.page = PAGES[p] ? p : "dashboard";
  if (state.user && state.page !== before) logUse("화면", PAGES[state.page], "");
  if (p === "tasks" && sub === "person") state.page = "personal";  // 예전 주소(개인별 업무 탭)
  if (state.page === "tasks" && ["week", "area"].includes(sub)) state.taskTab = sub;
  if (state.page === "leave" && ["list", "cal"].includes(sub)) state.leaveTab = sub;
  $("#sidebar").classList.remove("open");
  render();
}
window.addEventListener("hashchange", route);
document.querySelectorAll('.nav a[data-page="reviews"]').forEach(a => a.addEventListener("click", () => {
  Object.assign(state.rvFilter, { stage: "_open", sort: ["accepted", -1] });
  if (state.page === "reviews") render();
}));
$("#btnReload").onclick = () => load(true);
$("#menuBtn").onclick = () => $("#sidebar").classList.toggle("open");
setInterval(() => { if (!document.hidden) load(); }, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });

route();
load();
