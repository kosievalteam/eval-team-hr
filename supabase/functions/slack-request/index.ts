// Slack 메시지 → 팀장 › 업무 요청(hr_orders) 기록.
//   팀장이 팀원에게 보낸 DM(또는 받은 메시지)의 ⋯ 메뉴 → '업무 요청으로 기록'(메시지 단축키, callback_id = hr_request)
//   → 담당·요청 사항·세부 내용·기한을 미리 채운 창이 뜨고, 저장하면 hr_orders에 들어간다. 저장 후 팀장에게 확인 DM.
//   POST /slack-request   Slack Interactivity Request URL (Slack 서명으로 확인, JWT 확인은 끔)
// 앱이 DM 내용을 따로 읽지 않는다: 단축키를 누른 그 메시지 글만 Slack이 보내 준다.
// 쓸 수 있는 사람: hr_onedrive.slack_users {"이름":"U…"}로 찾은 이름이 hr_members의 관리자(is_admin)인 사람만.
// 비밀값(Edge Function Secrets): SLACK_SIGNING_SECRET(Slack 앱 › Basic Information › Signing Secret), SLACK_BOT_TOKEN
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CALLBACK = "hr_request";
const MODAL = "hr_request_modal";

// ---------------------------------------------------------------- Slack
async function verify(req: Request, body: string) {
  const secret = Deno.env.get("SLACK_SIGNING_SECRET");
  if (!secret) throw new Error("SLACK_SIGNING_SECRET이 없습니다");
  const ts = req.headers.get("x-slack-request-timestamp") || "";
  const sig = req.headers.get("x-slack-signature") || "";
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;  // 5분 넘은 요청(재전송 공격) 거절
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v0:${ts}:${body}`)));
  const want = "v0=" + [...mac].map(b => b.toString(16).padStart(2, "0")).join("");
  if (want.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
async function slack(method: string, body: Record<string, unknown>) {
  const tok = Deno.env.get("SLACK_BOT_TOKEN");
  if (!tok) throw new Error("SLACK_BOT_TOKEN이 없습니다");
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: "POST", headers: { Authorization: "Bearer " + tok.trim(), "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body),
  });
  const j = await res.json();
  if (!j.ok) throw new Error(`Slack ${method}: ${j.error}${j.response_metadata?.messages ? " " + j.response_metadata.messages.join(" ") : ""}`);
  return j;
}
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } });
const ok = () => new Response("", { status: 200 });

// ---------------------------------------------------------------- 팀원·팀장
type Team = { names: string[]; slackName: Record<string, string>; slackId: Record<string, string> };
async function team(): Promise<Team> {
  const [{ data: od }, { data: snap }, { data: mem }] = await Promise.all([
    db.from("hr_onedrive").select("slack_users").eq("id", 1).single(),
    db.from("hr_snapshot").select("data").eq("id", "main").single(),
    db.from("hr_members").select("name").eq("active", true),
  ]);
  const active = new Set((mem || []).map(m => m.name));
  // 화면 순서(hr_snapshot.members) 그대로, 명단에 없는 사람(퇴사자)은 뺀다
  const order: string[] = ((snap?.data?.members || []) as { name: string }[]).map(m => m.name).filter(n => active.has(n));
  const names = [...order, ...[...active].filter(n => !order.includes(n)).sort()];
  const slackId: Record<string, string> = od?.slack_users || {};
  const slackName = Object.fromEntries(Object.entries(slackId).map(([n, id]) => [id, n]));
  return { names, slackName, slackId };
}
async function leadOf(userId: string, t: Team) {
  const name = t.slackName[userId];
  if (!name) return null;
  const { data } = await db.from("hr_members").select("name,email").eq("name", name).eq("active", true).eq("is_admin", true);
  return data?.[0] || null;
}

// ---------------------------------------------------------------- 메시지 글 → 창 기본값
const kst = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
function cleanText(raw: string, t: Team) {
  return String(raw || "")
    .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => (t.slackName[id] ? "@" + t.slackName[id] : ""))
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)").replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, "#$1").replace(/<!(here|channel|everyone)>/g, "@$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
}
// '~12/10', '12/10까지', '12월 10일까지' → 기한(YYYY-MM-DD). 이미 두 달 넘게 지난 날짜면 내년으로 본다.
function dueOf(text: string, today: string) {
  const m = text.match(/~\s*(\d{1,2})\s*[\/.월]\s*(\d{1,2})|(\d{1,2})\s*[\/.월]\s*(\d{1,2})\s*일?\s*(?:\([^)]*\)\s*)?까지/);
  if (!m) return null;
  const mo = Number(m[1] || m[3]), d = Number(m[2] || m[4]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let y = Number(today.slice(0, 4));
  const z = (n: number) => String(n).padStart(2, "0");
  if (`${y}-${z(mo)}-${z(d)}` < kst(Date.parse(today) - 60 * 864e5)) y++;
  return `${y}-${z(mo)}-${z(d)}`;
}
function defaults(msg: { text?: string; user?: string; ts?: string }, lead: string, t: Team) {
  const text = cleanText(msg.text || "", t);
  const lines = text.split("\n").map(l => l.replace(/^\s*[-•·*▶○□◦]+\s*/, "").trim()).filter(Boolean);
  const who = new Set<string>();
  const author = msg.user ? t.slackName[msg.user] : "";
  if (author && author !== lead) who.add(author);  // 팀원이 보낸 메시지면 그 사람
  for (const n of t.names) if (n !== lead && text.includes(n)) who.add(n);  // 글에 적힌 이름
  let title = lines[0] || "";
  for (const n of t.names) title = title.replace(new RegExp(`\\s*@?${n}\\s*(님|씨)?`, "g"), " ");
  title = title.replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "").slice(0, 150) || (lines[0] || "").slice(0, 150);
  const day = msg.ts ? kst(Number(msg.ts) * 1000) : kst(Date.now());
  return { who: [...who], title, content: lines.length > 1 ? text.slice(0, 2900) : "", due: dueOf(text, day), day };
}

function modal(d: ReturnType<typeof defaults>, t: Team, lead: string) {
  const opt = (n: string) => ({ text: { type: "plain_text", text: n }, value: n });
  const people = t.names.filter(n => n !== lead);
  const pre = d.who.filter(n => people.includes(n));
  return {
    type: "modal", callback_id: MODAL,
    title: { type: "plain_text", text: "업무 요청 기록" },
    submit: { type: "plain_text", text: "저장" },
    close: { type: "plain_text", text: "취소" },
    blocks: [
      { type: "input", block_id: "who", optional: true, label: { type: "plain_text", text: "담당 팀원" },
        element: { type: "multi_static_select", action_id: "v", placeholder: { type: "plain_text", text: "여럿 선택 가능" },
          options: people.map(opt), ...(pre.length ? { initial_options: pre.map(opt) } : {}) } },
      { type: "input", block_id: "title", label: { type: "plain_text", text: "요청 사항" },
        element: { type: "plain_text_input", action_id: "v", max_length: 150, ...(d.title ? { initial_value: d.title } : {}) } },
      { type: "input", block_id: "content", optional: true, label: { type: "plain_text", text: "세부 내용" },
        element: { type: "plain_text_input", action_id: "v", multiline: true, max_length: 3000, ...(d.content ? { initial_value: d.content } : {}) } },
      { type: "input", block_id: "day", label: { type: "plain_text", text: "요청일" },
        element: { type: "datepicker", action_id: "v", initial_date: d.day } },
      { type: "input", block_id: "due", optional: true, label: { type: "plain_text", text: "기한" },
        element: { type: "datepicker", action_id: "v", ...(d.due ? { initial_date: d.due } : {}) } },
      { type: "context", elements: [{ type: "mrkdwn", text: "HR앱 팀장 › 업무 요청에 저장됩니다. 팀장만 볼 수 있고, 담당 팀원에게 따로 알리지 않습니다." }] },
    ],
  };
}

// ---------------------------------------------------------------- 요청 처리
async function handle(p: any) {
  const t = await team();
  if (p.type === "message_action" && p.callback_id === CALLBACK) {
    // 단축키를 누른 사람에게만 보이는 안내(response_url)
    const tell = (text: string) => p.response_url && fetch(p.response_url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ response_type: "ephemeral", text }) });
    const lead = await leadOf(p.user?.id, t);
    if (!lead) { await tell("업무 요청 기록은 팀장(HR앱 관리자)만 쓸 수 있습니다."); return ok(); }
    try {
      await slack("views.open", { trigger_id: p.trigger_id, view: modal(defaults(p.message || {}, lead.name, t), t, lead.name) });
    } catch (e) {
      console.error(e);
      await tell(`업무 요청 창을 열지 못했습니다. (${(e as Error).message || e})`);
    }
    return ok();
  }
  if (p.type === "view_submission" && p.view?.callback_id === MODAL) {
    const lead = await leadOf(p.user?.id, t);
    if (!lead) return json({ response_action: "errors", errors: { title: "팀장(HR앱 관리자)만 저장할 수 있습니다." } });
    const v = p.view.state.values;
    const row = {
      order_date: v.day.v.selected_date || kst(Date.now()),
      assignees: (v.who.v.selected_options || []).map((o: { value: string }) => o.value).join(", "),
      title: String(v.title.v.value || "").trim(),
      content: String(v.content.v.value || "").trim(),
      due: v.due.v.selected_date || null,
      status: "진행 중",
      created_by: lead.email.toLowerCase(),
    };
    if (!row.title) return json({ response_action: "errors", errors: { title: "요청 사항을 적어 주세요." } });
    const { error } = await db.from("hr_orders").insert(row);
    if (error) return json({ response_action: "errors", errors: { title: `저장하지 못했습니다: ${error.message}` } });
    const note = `✅ 업무 요청에 기록했습니다 · ${row.assignees || "담당 없음"} · ${row.title}${row.due ? ` (기한 ${Number(row.due.slice(5, 7))}/${Number(row.due.slice(8))})` : ""}`;
    const dm = slack("chat.postMessage", { channel: p.user.id, text: note }).catch(e => console.error(e));
    // @ts-ignore EdgeRuntime은 Supabase Edge Functions에만 있다
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(dm);
    return ok();  // 빈 200 = 창 닫기
  }
  return ok();
}

Deno.serve(async req => {
  if (req.method !== "POST") return new Response("Slack 업무 요청 연동", { status: 200 });
  const body = await req.text();
  try {
    if (!(await verify(req, body))) return new Response("invalid signature", { status: 401 });
  } catch (e) {
    console.error(e);
    return new Response(String((e as Error).message || e), { status: 500 });
  }
  try {
    const p = JSON.parse(new URLSearchParams(body).get("payload") || "{}");
    return await handle(p);
  } catch (e) {
    console.error(e);
    return ok();  // Slack에 오류를 되돌려도 사용자에게 보이지 않으므로 기록만 남긴다
  }
});
