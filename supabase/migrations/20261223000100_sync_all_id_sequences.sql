-- Rows seeded with explicit ids left these counters behind, which makes the
-- next insert fail with a duplicate key. Only moves counters forwards.
do $$
declare
  t text;
  seq text;
begin
  foreach t in array array['departments', 'courses', 'subjects', 'students', 'examinations', 'hall_tickets'] loop
    seq := pg_get_serial_sequence('public.' || t, 'id');
    execute format(
      'select setval(%L, greatest((select last_value from %s), (select coalesce(max(id), 1) from public.%I)))',
      seq, seq, t
    );
  end loop;
end $$;
