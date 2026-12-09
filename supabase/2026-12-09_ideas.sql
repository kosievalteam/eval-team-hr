-- 업무 아이디어 인벤토리 (2026-12-09). 업무 › 아이디어 인벤토리.
-- 팀원 누구나 아이디어를 올리고(수정·삭제는 작성자·관리자), 공감·의견을 단다.
-- 진행 상태(제안 → 검토 중 → 채택/보류 → 완료)와 팀장 의견은 관리자(팀장)만 바꾼다(트리거로 막음).
create table if not exists public.hr_ideas (
  id bigint generated always as identity primary key,
  title text not null,                               -- 아이디어 제목
  body text not null default '',                     -- 내용(배경·기대효과 등)
  area text not null default '',                     -- 업무영역(성과평가·사전협의·현황조사·만족도조사·공통)
  author text not null default '',                   -- 제안자 이름
  status text not null default '제안' check (status in ('제안', '검토 중', '채택', '보류', '완료')),
  lead_note text not null default '',                -- 팀장 의견
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists hr_ideas_touch on public.hr_ideas;
create trigger hr_ideas_touch before update on public.hr_ideas for each row execute function public.hr_touch();

-- 관리자가 아니면 상태·팀장 의견을 바꿀 수 없다(새 글은 '제안', 빈 팀장 의견으로 시작)
-- (security definer로 두면 current_user가 바뀌어 앱 사용자를 못 가리므로 hr_weekly_guard처럼 일반 함수로 둔다)
create or replace function public.hr_ideas_guard() returns trigger
language plpgsql set search_path to '' as $$
begin
  if current_user = 'authenticated' and not public.hr_is_admin() then
    if tg_op = 'INSERT' then
      new.status := '제안'; new.lead_note := '';
    else
      new.status := old.status; new.lead_note := old.lead_note;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists hr_ideas_guard on public.hr_ideas;
create trigger hr_ideas_guard before insert or update on public.hr_ideas for each row execute function public.hr_ideas_guard();

alter table public.hr_ideas enable row level security;
revoke all on public.hr_ideas from anon;
drop policy if exists hr_ideas_read on public.hr_ideas;
drop policy if exists hr_ideas_ins on public.hr_ideas;
drop policy if exists hr_ideas_upd on public.hr_ideas;
drop policy if exists hr_ideas_del on public.hr_ideas;
create policy hr_ideas_read on public.hr_ideas for select to authenticated using ((select public.hr_is_member()));
create policy hr_ideas_ins on public.hr_ideas for insert to authenticated
  with check ((select public.hr_is_member()) and lower(created_by) = (select public.hr_my_email()));
create policy hr_ideas_upd on public.hr_ideas for update to authenticated
  using ((select public.hr_is_admin()) or lower(created_by) = (select public.hr_my_email()))
  with check ((select public.hr_is_admin()) or lower(created_by) = (select public.hr_my_email()));
create policy hr_ideas_del on public.hr_ideas for delete to authenticated
  using ((select public.hr_is_admin()) or lower(created_by) = (select public.hr_my_email()));

-- 공감: 한 사람이 한 아이디어에 한 번. 본인 것만 누르고 취소.
create table if not exists public.hr_idea_likes (
  idea_id bigint not null references public.hr_ideas (id) on delete cascade,
  email text not null default lower(auth.jwt() ->> 'email'),
  name text not null default '',
  created_at timestamptz not null default now(),
  primary key (idea_id, email)
);
alter table public.hr_idea_likes enable row level security;
revoke all on public.hr_idea_likes from anon;
drop policy if exists hr_idea_likes_read on public.hr_idea_likes;
drop policy if exists hr_idea_likes_ins on public.hr_idea_likes;
drop policy if exists hr_idea_likes_del on public.hr_idea_likes;
create policy hr_idea_likes_read on public.hr_idea_likes for select to authenticated using ((select public.hr_is_member()));
create policy hr_idea_likes_ins on public.hr_idea_likes for insert to authenticated
  with check ((select public.hr_is_member()) and lower(email) = (select public.hr_my_email()));
create policy hr_idea_likes_del on public.hr_idea_likes for delete to authenticated
  using (lower(email) = (select public.hr_my_email()));

-- 의견(댓글): 팀원 누구나, 수정·삭제는 작성자·관리자
create table if not exists public.hr_idea_comments (
  id bigint generated always as identity primary key,
  idea_id bigint not null references public.hr_ideas (id) on delete cascade,
  author text not null default '',
  body text not null,
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hr_idea_comments_idea on public.hr_idea_comments (idea_id);
drop trigger if exists hr_idea_comments_touch on public.hr_idea_comments;
create trigger hr_idea_comments_touch before update on public.hr_idea_comments for each row execute function public.hr_touch();
alter table public.hr_idea_comments enable row level security;
revoke all on public.hr_idea_comments from anon;
drop policy if exists hr_idea_comments_read on public.hr_idea_comments;
drop policy if exists hr_idea_comments_ins on public.hr_idea_comments;
drop policy if exists hr_idea_comments_upd on public.hr_idea_comments;
drop policy if exists hr_idea_comments_del on public.hr_idea_comments;
create policy hr_idea_comments_read on public.hr_idea_comments for select to authenticated using ((select public.hr_is_member()));
create policy hr_idea_comments_ins on public.hr_idea_comments for insert to authenticated
  with check ((select public.hr_is_member()) and lower(created_by) = (select public.hr_my_email()));
create policy hr_idea_comments_upd on public.hr_idea_comments for update to authenticated
  using ((select public.hr_is_admin()) or lower(created_by) = (select public.hr_my_email()))
  with check ((select public.hr_is_admin()) or lower(created_by) = (select public.hr_my_email()));
create policy hr_idea_comments_del on public.hr_idea_comments for delete to authenticated
  using ((select public.hr_is_admin()) or lower(created_by) = (select public.hr_my_email()));

-- 사용 로그: 아이디어·의견 추가·수정·삭제(공감은 남기지 않음). hr_audit은 2026-12-08_task_files.sql 판에 이름 둘만 더함.
create or replace function public.hr_audit() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  diff jsonb;
  label text := case tg_table_name
    when 'hr_leave' then '근태' when 'hr_notices' then '공지사항' when 'hr_weeks' then '주간업무 주차'
    when 'hr_weekly' then '팀주간업무' when 'hr_tasks' then '개인별업무' when 'hr_review' then '협의검토 입력'
    when 'hr_duty' then '업무분장' when 'hr_events' then '팀 일정' when 'hr_pc_log' then '공용 PC 사용대장'
    when 'hr_supply' then '사무용품 신청대장' when 'hr_minutes' then '회의록' when 'hr_orders' then '업무 요청'
    when 'hr_task_files' then '개인별업무 파일' when 'hr_ideas' then '아이디어' when 'hr_idea_comments' then '아이디어 의견'
    else tg_table_name end;
  em text := lower(auth.jwt() ->> 'email');
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_array(o.value, n.value)) into diff
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value and n.key not in ('updated_at');
    if diff is null then return new; end if;
  end if;
  insert into public.hr_user_log (email, name, kind, target, detail, data)
  values (em, coalesce(public.hr_my_name(), case when em is null then '시스템' else em end),
          case tg_op when 'INSERT' then '추가' when 'UPDATE' then '수정' else '삭제' end, label,
          left(concat_ws(' · ', r ->> 'no', r ->> 'name', r ->> 'requester', r ->> 'user_name', r ->> 'owner',
                         r ->> 'title', r ->> 'meet_date', r ->> 'area', r ->> 'kind', r ->> 'start_date', r ->> 'req_date'), 200),
          case when tg_op = 'UPDATE' then diff else r end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists hr_audit on public.hr_ideas;
create trigger hr_audit after insert or update or delete on public.hr_ideas for each row execute function public.hr_audit();
drop trigger if exists hr_audit on public.hr_idea_comments;
create trigger hr_audit after insert or update or delete on public.hr_idea_comments for each row execute function public.hr_audit();
