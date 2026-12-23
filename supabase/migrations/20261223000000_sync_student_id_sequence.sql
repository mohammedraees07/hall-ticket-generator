-- Students 1 and 6 were added with fixed ids to match their login accounts.
-- Move the sequence past the highest id so the next new student does not
-- collide with an existing one. Never moves it backwards.
select setval(
  pg_get_serial_sequence('public.students', 'id'),
  greatest(
    (select last_value from public.students_id_seq),
    (select coalesce(max(id), 1) from public.students)
  )
);
