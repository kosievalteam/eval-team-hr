-- 업무지시 기록 (2026-12-07). 업무 › 업무지시.
-- 팀장(관리자, hr_members.is_admin)이 팀원에게 지시한 사항을 기록한다. 읽기·쓰기 모두 관리자만(DB에서 막음).
-- 담당 팀원에게도 보이지 않는다(개인별업무의 '팀장만 보기'와 달리 담당자도 못 봄).
create table if not exists public.hr_orders (
  id bigint generated always as identity primary key,
  order_date date not null default current_date,   -- 지시일
  assignees text not null default '',              -- 담당 팀원(쉼표로 구분, 예: "박해연, 조가영")
  title text not null,                              -- 지시 사항
  content text not null default '',                 -- 세부 내용
  due date,                                         -- 기한
  status text not null default '진행 중' check (status in ('진행 중', '완료', '보류')),
  done date,                                        -- 완료일
  result text not null default '',                  -- 결과·메모
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hr_orders_date on public.hr_orders (order_date desc);
drop trigger if exists hr_orders_touch on public.hr_orders;
create trigger hr_orders_touch before update on public.hr_orders for each row execute function public.hr_touch();
alter table public.hr_orders enable row level security;
revoke all on public.hr_orders from anon;
drop policy if exists hr_orders_admin on public.hr_orders;
create policy hr_orders_admin on public.hr_orders for all to authenticated
  using ((select public.hr_is_admin())) with check ((select public.hr_is_admin()));

-- 사용 로그(관리자 › 사용 로그)에 '업무지시'로 남긴다. hr_audit은 2026-11-15_minutes.sql 판에 이름 하나만 더함.
create or replace function public.hr_audit() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  diff jsonb;
  label text := case tg_table_name
    when 'hr_leave' then '근태' when 'hr_notices' then '공지사항' when 'hr_weeks' then '주간업무 주차'
    when 'hr_weekly' then '팀주간업무' when 'hr_tasks' then '개인별업무' when 'hr_review' then '협의검토 입력'
    when 'hr_duty' then '업무분장' when 'hr_events' then '팀 일정' when 'hr_pc_log' then '공용 PC 사용대장'
    when 'hr_supply' then '사무용품 신청대장' when 'hr_minutes' then '회의록' when 'hr_orders' then '업무지시'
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
drop trigger if exists hr_audit on public.hr_orders;
create trigger hr_audit after insert or update or delete on public.hr_orders for each row execute function public.hr_audit();
