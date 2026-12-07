-- 메뉴 이름 변경: 업무지시 → 업무 요청 (2026-12-07). 표(hr_orders)·권한은 그대로, 사용 로그에 보이는 이름만 바꾼다.
-- 이미 남은 로그는 '업무지시'로 그대로 둔다.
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
