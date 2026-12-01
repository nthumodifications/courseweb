-- Clean up HTML non-breaking space entities (&#160;, &#xA0;, &nbsp;) and
-- literal U+00A0 characters in existing courses rows.
-- Idempotent: only touches rows containing one of the dirty tokens.

create or replace function pg_temp.has_course_nbsp(value text)
returns boolean
language sql
immutable
as $$
  select
    value is not null
    and (
      strpos(value, chr(160)) > 0
      or value ~* '(&#0*160;|&#x0*a0;|&nbsp;)'
    );
$$;

create or replace function pg_temp.clean_course_nbsp(value text)
returns text
language sql
immutable
as $$
  select case
    when value is null then null
    else regexp_replace(
      replace(value, chr(160), ' '),
      '(&#0*160;|&#x0*a0;|&nbsp;)',
      ' ',
      'gi'
    )
  end;
$$;

create or replace function pg_temp.clean_course_nbsp_array(values_arr text[])
returns text[]
language sql
immutable
as $$
  select case
    when values_arr is null then null
    else coalesce(
      (
        select array_agg(pg_temp.clean_course_nbsp(elem) order by ord)
        from unnest(values_arr) with ordinality as t(elem, ord)
      ),
      '{}'::text[]
    )
  end;
$$;

update public.courses
set
  name_zh = pg_temp.clean_course_nbsp(name_zh),
  name_en = pg_temp.clean_course_nbsp(name_en),
  teacher_zh = pg_temp.clean_course_nbsp_array(teacher_zh),
  teacher_en = pg_temp.clean_course_nbsp_array(teacher_en),
  venues = pg_temp.clean_course_nbsp_array(venues),
  restrictions = pg_temp.clean_course_nbsp(restrictions),
  note = pg_temp.clean_course_nbsp(note),
  ge_target = pg_temp.clean_course_nbsp(ge_target),
  ge_type = pg_temp.clean_course_nbsp(ge_type),
  closed_mark = pg_temp.clean_course_nbsp(closed_mark),
  cross_discipline = pg_temp.clean_course_nbsp_array(cross_discipline),
  first_specialization = pg_temp.clean_course_nbsp_array(first_specialization),
  second_specialization = pg_temp.clean_course_nbsp_array(second_specialization),
  compulsory_for = pg_temp.clean_course_nbsp_array(compulsory_for),
  elective_for = pg_temp.clean_course_nbsp_array(elective_for),
  updated_at = now()
where
  pg_temp.has_course_nbsp(name_zh)
  or pg_temp.has_course_nbsp(name_en)
  or pg_temp.has_course_nbsp(array_to_string(teacher_zh, ' '))
  or pg_temp.has_course_nbsp(array_to_string(teacher_en, ' '))
  or pg_temp.has_course_nbsp(array_to_string(venues, ' '))
  or pg_temp.has_course_nbsp(restrictions)
  or pg_temp.has_course_nbsp(note)
  or pg_temp.has_course_nbsp(ge_target)
  or pg_temp.has_course_nbsp(ge_type)
  or pg_temp.has_course_nbsp(closed_mark)
  or pg_temp.has_course_nbsp(array_to_string(cross_discipline, ' '))
  or pg_temp.has_course_nbsp(array_to_string(first_specialization, ' '))
  or pg_temp.has_course_nbsp(array_to_string(second_specialization, ' '))
  or pg_temp.has_course_nbsp(array_to_string(compulsory_for, ' '))
  or pg_temp.has_course_nbsp(array_to_string(elective_for, ' '));
