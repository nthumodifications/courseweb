-- Enrollment over time. NTHU processes selections once a day and the sync
-- overwrites courses.enrolled, so each day's number is kept here. A row is
-- written only when enrolled or capacity changed. This is separate from
-- course_changes, which drives notifications.
create table if not exists public.course_enrollment_history (
  raw_id text not null references public.courses(raw_id) on delete cascade,
  recorded_on date not null,
  enrolled integer not null,
  capacity integer,
  primary key (raw_id, recorded_on)
);

alter table public.course_enrollment_history enable row level security;

revoke all on table public.course_enrollment_history from anon, authenticated;
grant select on table public.course_enrollment_history to anon, authenticated;

drop policy if exists "Course enrollment history is publicly readable"
  on public.course_enrollment_history;
create policy "Course enrollment history is publicly readable"
  on public.course_enrollment_history
  for select
  to anon, authenticated
  using (true);

create or replace function public.record_course_enrollment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.enrolled is null then
    return null;
  end if;
  if tg_op = 'UPDATE'
    and new.enrolled is not distinct from old.enrolled
    and new.capacity is not distinct from old.capacity then
    return null;
  end if;

  insert into public.course_enrollment_history
    (raw_id, recorded_on, enrolled, capacity)
  values (
    new.raw_id,
    (now() at time zone 'Asia/Taipei')::date,
    new.enrolled,
    new.capacity
  )
  on conflict (raw_id, recorded_on) do update
    set enrolled = excluded.enrolled, capacity = excluded.capacity;
  return null;
exception when others then
  -- History must never block the course sync.
  raise warning 'course_enrollment_history %: %', new.raw_id, sqlerrm;
  return null;
end;
$$;

revoke all on function public.record_course_enrollment()
  from public, anon, authenticated;

drop trigger if exists course_enrollment_history_trigger on public.courses;
create trigger course_enrollment_history_trigger
after insert or update of enrolled, capacity on public.courses
for each row
execute function public.record_course_enrollment();

-- Starting point for the semester in progress and anything already published.
insert into public.course_enrollment_history
  (raw_id, recorded_on, enrolled, capacity)
select
  raw_id,
  (now() at time zone 'Asia/Taipei')::date,
  enrolled,
  capacity
from public.courses
where semester >= '11510' and enrolled is not null
on conflict do nothing;
