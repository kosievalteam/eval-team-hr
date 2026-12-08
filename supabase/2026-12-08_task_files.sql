-- 개인별업무 결과물 파일 (2026-12-08). Supabase Storage 비공개 버킷 hr-task-files(파일당 30MB).
-- 보기·올리기·지우기는 팀장(관리자)과 그 업무의 담당자(owner)만. 다른 팀원에게는 파일 이름도 보이지 않는다(DB에서 막음).
-- 여러 주에 걸친 업무는 다음 주차로 복사되므로(origin_id), 파일은 원래 업무 id(= coalesce(origin_id, id))에 붙여
-- 어느 주차에서 보든 같은 파일이 보이게 한다. 저장 경로는 '<원래 업무 id>/<무작위 id>.<확장자>', 원래 이름은 hr_task_files.name.

create table if not exists public.hr_task_files (
  id bigint generated always as identity primary key,
  task_root bigint not null,                        -- coalesce(hr_tasks.origin_id, hr_tasks.id)
  path text not null unique,                        -- 저장소 경로
  name text not null,                               -- 원래 파일 이름
  size bigint not null default 0,
  uploaded_by text default (auth.jwt() ->> 'email'),
  uploader text not null default '',               -- 올린 사람 이름
  created_at timestamptz not null default now()
);
create index if not exists hr_task_files_root on public.hr_task_files (task_root);

-- 이 업무(원래 id)의 파일을 다룰 수 있는가: 관리자, 또는 그 업무(어느 주차든)의 담당자
create or replace function public.hr_task_files_ok(p_root bigint) returns boolean
language sql stable security definer set search_path to '' as $$
  select public.hr_is_admin() or exists (
    select 1 from public.hr_tasks t
     where coalesce(t.origin_id, t.id) = p_root and t.owner = public.hr_my_name())
$$;
-- 저장소 경로 '<id>/…'의 앞부분으로 판단(숫자가 아니면 거절)
create or replace function public.hr_task_files_path_ok(p_name text) returns boolean
language sql stable security definer set search_path to '' as $$
  select case when split_part(p_name, '/', 1) ~ '^\d{1,18}$'
              then public.hr_task_files_ok(split_part(p_name, '/', 1)::bigint) else false end
$$;
revoke execute on function public.hr_task_files_ok(bigint) from public, anon;
revoke execute on function public.hr_task_files_path_ok(text) from public, anon;
grant execute on function public.hr_task_files_ok(bigint) to authenticated;
grant execute on function public.hr_task_files_path_ok(text) to authenticated;

alter table public.hr_task_files enable row level security;
revoke all on public.hr_task_files from anon;
drop policy if exists hr_task_files_read on public.hr_task_files;
drop policy if exists hr_task_files_ins on public.hr_task_files;
drop policy if exists hr_task_files_del on public.hr_task_files;
create policy hr_task_files_read on public.hr_task_files for select to authenticated
  using (public.hr_task_files_ok(task_root));
create policy hr_task_files_ins on public.hr_task_files for insert to authenticated
  with check (public.hr_task_files_ok(task_root) and lower(uploaded_by) = (select public.hr_my_email())
              and split_part(path, '/', 1) = task_root::text);
create policy hr_task_files_del on public.hr_task_files for delete to authenticated
  using (public.hr_task_files_ok(task_root));

insert into storage.buckets (id, name, public, file_size_limit)
values ('hr-task-files', 'hr-task-files', false, 31457280)
on conflict (id) do update set public = false, file_size_limit = 31457280;

drop policy if exists hr_task_files_obj_read on storage.objects;
drop policy if exists hr_task_files_obj_ins on storage.objects;
drop policy if exists hr_task_files_obj_del on storage.objects;
create policy hr_task_files_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'hr-task-files' and public.hr_task_files_path_ok(name));
create policy hr_task_files_obj_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-task-files' and public.hr_task_files_path_ok(name));
create policy hr_task_files_obj_del on storage.objects for delete to authenticated
  using (bucket_id = 'hr-task-files' and public.hr_task_files_path_ok(name));

-- 사용 로그에 '개인별업무 파일'로 남긴다(hr_audit은 2026-12-07_work_orders_rename.sql 판에 이름 하나만 더함)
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
    when 'hr_task_files' then '개인별업무 파일'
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
drop trigger if exists hr_audit on public.hr_task_files;
create trigger hr_audit after insert or update or delete on public.hr_task_files for each row execute function public.hr_audit();
