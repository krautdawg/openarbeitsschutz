-- Worked example of design.md section 8 as rows, then every refusal the schema promises. Run after the migrations:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema-check.sql
-- L0 turns this file into tests/safety/foundation.test.ts. All people and firms are invented.
\set QUIET on
begin;

create temp table ids (k text primary key, id uuid not null default uuidv7());
insert into ids (k) values ('org'), ('user'), ('jo'), ('ay'), ('be'), ('le'), ('ma'),
  ('t_gen'), ('t_sub'), ('t_aid'), ('i1'), ('i2'), ('i3'), ('i4'), ('i5'),
  ('p1'), ('p2'), ('p3'), ('p4'), ('p5'), ('n1'), ('n2'), ('n3'), ('n4'), ('n5'),
  ('a1'), ('v1'), ('v2'), ('h1'), ('act'), ('m1'), ('m2'), ('m3'), ('f_wp'), ('f_rec'), ('q4');
create function pg_temp.i(text) returns uuid language sql as $$ select id from ids where k = $1 $$;

insert into organization (id, name) values (pg_temp.i('org'), 'Tischlerei Beispielholz');
select ov_seed_builtin_roles(pg_temp.i('org'));
insert into app_user (id, organization_id, email, name) values (pg_temp.i('user'), pg_temp.i('org'), 'h.birk@example.org', 'H. Birk');
insert into file (id, organization_id, sha256, size_bytes, mime_type, name, purpose) values
  (pg_temp.i('f_wp'), pg_temp.i('org'), repeat('a', 64), 1, 'application/pdf', 'beurteilung.pdf', 'workplace'),
  (pg_temp.i('f_rec'), pg_temp.i('org'), repeat('b', 64), 1, 'image/jpeg', 'liste.jpg', 'records');
insert into safety_profile (organization_id, insurer, digest_user_id) values (pg_temp.i('org'), 'bghm', pg_temp.i('user'));

insert into person (id, organization_id, last_name, first_name, birth_date) values
  (pg_temp.i('jo'), pg_temp.i('org'), 'Weiß', 'Jörg', null), (pg_temp.i('ay'), pg_temp.i('org'), 'Demir', 'Ayla', null),
  (pg_temp.i('be'), pg_temp.i('org'), 'Kröger', 'Ben', '2010-06-12'), (pg_temp.i('le'), pg_temp.i('org'), 'Sommer', 'Lena', '2009-02-05'),
  (pg_temp.i('ma'), pg_temp.i('org'), 'Nowak', 'Marek', null);
insert into employment (person_id, organization_id, starts_on)
  select pg_temp.i(k), pg_temp.i('org'), d::date from (values ('jo', '2015-02-01'), ('ay', '2019-09-01'), ('be', '2026-08-01'), ('le', '2025-08-01'), ('ma', '2027-04-01')) x(k, d);

insert into topic (id, organization_id, kind, name, frame, applies_to_all, needs_signature) values
  (pg_temp.i('t_gen'), pg_temp.i('org'), 'instruction', 'Allgemeine Unterweisung', 'workplace', true, false),
  (pg_temp.i('t_sub'), pg_temp.i('org'), 'instruction', 'Unterweisung Gefahrstoffe', 'substances', false, true),
  (pg_temp.i('t_aid'), pg_temp.i('org'), 'qualification', 'Erste-Hilfe-Kurs', 'none', false, false);
insert into person_topic (organization_id, person_id, topic_id, undated) values
  (pg_temp.i('org'), pg_temp.i('jo'), pg_temp.i('t_sub'), true), (pg_temp.i('org'), pg_temp.i('ay'), pg_temp.i('t_sub'), false),
  (pg_temp.i('org'), pg_temp.i('jo'), pg_temp.i('t_aid'), false);
insert into interval_rule (organization_id, topic_id, valid_from, months, basis, source_label, source_url, reason) values
  (pg_temp.i('org'), pg_temp.i('t_gen'), '2026-01-01', 12, 'statute', '§ 6 Abs. 4 ArbStättV', 'https://www.gesetze-im-internet.de/arbst_ttv_2004/__6.html', null),
  (pg_temp.i('org'), pg_temp.i('t_sub'), '2026-01-01', 12, 'statute', '§ 14 Abs. 2 GefStoffV', 'https://www.gesetze-im-internet.de/gefstoffv_2010/__14.html', null),
  (pg_temp.i('org'), pg_temp.i('t_aid'), '2026-01-01', 24, 'own', null, null, 'Eigene Festlegung, Wert des Unfallversicherungsträgers noch nachtragen'),
  (pg_temp.i('org'), null, '2026-01-01', 36, 'own', null, null, 'Eigene Festlegung, Wert des Unfallversicherungsträgers noch nachtragen');

insert into instruction (id, organization_id, kind, held_on, conducted_by) values
  (pg_temp.i('i1'), pg_temp.i('org'), 'instruction', '2026-03-10', 'H. Birk'), (pg_temp.i('i2'), pg_temp.i('org'), 'instruction', '2026-03-15', 'H. Birk'),
  (pg_temp.i('i3'), pg_temp.i('org'), 'instruction', '2026-08-31', 'H. Birk'), (pg_temp.i('i4'), pg_temp.i('org'), 'instruction', '2027-01-20', 'H. Birk'),
  (pg_temp.i('i5'), pg_temp.i('org'), 'qualification', '2025-03-20', 'Muster Kursanbieter');
insert into instruction_topic (organization_id, instruction_id, topic_id)
  select pg_temp.i('org'), pg_temp.i(a), pg_temp.i(b) from (values ('i1', 't_gen'), ('i2', 't_gen'), ('i3', 't_gen'), ('i4', 't_sub'), ('i5', 't_aid')) x(a, b);
insert into instruction_participant (organization_id, instruction_id, person_id, present)
  select pg_temp.i('org'), pg_temp.i(a), pg_temp.i(b), true from (values ('i1', 'jo'), ('i2', 'ay'), ('i3', 'be'), ('i3', 'le'), ('i4', 'ay'), ('i5', 'jo')) x(a, b);
-- absent on 31.08.2026, so this day does not count for him
insert into instruction_participant (organization_id, instruction_id, person_id, present) values (pg_temp.i('org'), pg_temp.i('i3'), pg_temp.i('jo'), false);
update instruction set sheet_file_id = pg_temp.i('f_rec') where id in (pg_temp.i('i1'), pg_temp.i('i2'), pg_temp.i('i3'), pg_temp.i('i5'));

insert into equipment (id, organization_id, number, name, location)
  select pg_temp.i(lower(n)), pg_temp.i('org'), n, a, l from (values ('P1', 'Stehleiter 5 Stufen', 'Werkstatt'), ('P2', 'Formatkreissäge', 'Werkstatt'), ('P3', 'Kompressor', 'Lager'), ('P4', 'Gabelstapler', 'Hof'), ('P5', 'Feuerlöscher Werkstatt', 'Werkstatt')) x(n, a, l);
insert into inspection_plan (id, organization_id, equipment_id, name) select pg_temp.i('n' || g), pg_temp.i('org'), pg_temp.i('p' || g), 'Prüfung' from generate_series(1, 5) g;
insert into interval_rule (organization_id, plan_id, valid_from, months, basis, reason)
  select pg_temp.i('org'), pg_temp.i(k), '2026-01-01', m, 'own', 'aus der eigenen Liste übernommen' from (values ('n1', 12), ('n2', 12), ('n4', 12), ('n5', 24)) x(k, m);
insert into inspection (id, organization_id, plan_id, done_on, done_precision, result, defect, inspector_name) values
  (uuidv7(), pg_temp.i('org'), pg_temp.i('n1'), '2026-03-01', 'month', 'ok', null, 'H. Birk'),
  (uuidv7(), pg_temp.i('org'), pg_temp.i('n2'), '2025-09-14', 'day', 'ok', null, 'Muster Prüfdienst'),
  (uuidv7(), pg_temp.i('org'), pg_temp.i('n3'), '2026-02-02', 'day', 'ok', null, null),
  (pg_temp.i('q4'), pg_temp.i('org'), pg_temp.i('n4'), '2026-11-22', 'day', 'defect', 'Hupe defekt', 'Muster Prüfdienst'),
  (uuidv7(), pg_temp.i('org'), pg_temp.i('n5'), '2025-05-05', 'day', 'ok', null, 'Muster Brandschutz');
update inspection set file_id = pg_temp.i('f_rec'), signed = true where inspector_name is not null;

insert into care_event (organization_id, kind, held_on, provided_by, file_id) values (pg_temp.i('org'), 'assessment_support', '2024-06-10', 'Muster Arbeitssicherheit', pg_temp.i('f_wp'));
insert into activity (id, organization_id, name, maternity_result, maternity_checked_on) values (pg_temp.i('act'), pg_temp.i('org'), 'Geselle', 'adaptation', '2026-03-02');
insert into assessment (id, organization_id, title, review_on) values (pg_temp.i('a1'), pg_temp.i('org'), 'Werkstatt und Montage', '2027-03-02');
insert into assessment_activity values (pg_temp.i('org'), pg_temp.i('a1'), pg_temp.i('act'));
insert into assessment_version (id, organization_id, assessment_id, number, origin, assessed_on, assessed_by) values (pg_temp.i('v1'), pg_temp.i('org'), pg_temp.i('a1'), 1, 'own', '2026-03-02', 'H. Birk mit Muster Arbeitssicherheit');
insert into hazard (organization_id, version_id, key, position, source, description, needs_action) values (pg_temp.i('org'), pg_temp.i('v1'), pg_temp.i('h1'), 1, 3, 'Schnittverletzung an der Formatkreissäge', true);
insert into measure (id, organization_id, assessment_id, hazard_key, text, level, responsible_name, due_on, done_on, done_file_id, checked_on, checked_by, effective) values
  (pg_temp.i('m1'), pg_temp.i('org'), pg_temp.i('a1'), pg_temp.i('h1'), 'Spaltkeil und Schutzhaube nachrüsten', 'technical', 'H. Birk', '2027-01-15', '2027-01-20', pg_temp.i('f_wp'), null, null, null),
  (pg_temp.i('m2'), pg_temp.i('org'), pg_temp.i('a1'), pg_temp.i('h1'), 'Schiebestock an die Säge hängen', 'organisational', 'H. Birk', '2027-04-01', null, null, null, null, null),
  (pg_temp.i('m3'), pg_temp.i('org'), pg_temp.i('a1'), null, 'Verkehrswege im Lager markieren', 'organisational', 'H. Birk', '2026-05-01', '2026-04-20', null, '2026-06-01', 'H. Birk', true);
update assessment_version set released_at = now(), released_by_label = 'H. Birk', frozen_file_id = pg_temp.i('f_wp'), frozen_sha256 = repeat('a', 64) where id = pg_temp.i('v1');

-- ---------- Refusals: each must fail with exactly this constraint name ----------
create temp table refusal (constraint_name text, statement text);
insert into refusal values
  ('interval_above_statute', $$insert into interval_rule (organization_id, topic_id, valid_from, months, basis, reason) values (pg_temp.i('org'), pg_temp.i('t_gen'), '2027-03-15', 13, 'own', 'zu lang')$$),
  ('interval_above_statute', $$insert into interval_rule (organization_id, topic_id, valid_from, once, basis, reason) values (pg_temp.i('org'), pg_temp.i('t_sub'), '2027-03-15', true, 'own', 'einmal')$$),
  ('interval_fixed', $$update interval_rule set months = 6 where topic_id = pg_temp.i('t_gen')$$),
  ('interval_months', $$insert into interval_rule (organization_id, topic_id, valid_from, basis, reason) values (pg_temp.i('org'), pg_temp.i('t_aid'), '2027-03-15', 'own', 'ohne Zahl')$$),
  ('interval_basis', $$insert into interval_rule (organization_id, topic_id, valid_from, months, basis) values (pg_temp.i('org'), pg_temp.i('t_aid'), '2027-03-15', 36, 'insurer')$$),
  ('interval_subject', $$insert into interval_rule (organization_id, topic_id, plan_id, valid_from, months, basis, reason) values (pg_temp.i('org'), pg_temp.i('t_aid'), pg_temp.i('n1'), '2027-03-15', 12, 'own', 'beides')$$),
  ('interval_day_key', $$insert into interval_rule (organization_id, valid_from, months, basis, reason) values (pg_temp.i('org'), '2026-01-01', 12, 'own', 'zweimal am Tag')$$),
  ('topic_fixed', $$update topic set frame = 'none' where id = pg_temp.i('t_sub')$$),
  ('topic_signature', $$update topic set needs_signature = false where id = pg_temp.i('t_sub')$$),
  ('topic_frame', $$insert into topic (organization_id, kind, name, frame) values (pg_temp.i('org'), 'qualification', 'Stapler', 'equipment')$$),
  ('instruction_topic_kind', $$insert into instruction_topic values (pg_temp.i('org'), pg_temp.i('i4'), pg_temp.i('t_aid'))$$),
  ('proof_fixed', $$update instruction set held_on = '2026-03-11' where id = pg_temp.i('i1')$$),
  ('proof_fixed', $$insert into instruction_participant (organization_id, instruction_id, person_id, present) values (pg_temp.i('org'), pg_temp.i('i1'), pg_temp.i('ma'), true)$$),
  ('proof_fixed', $$delete from instruction_participant where instruction_id = pg_temp.i('i1')$$),
  ('proof_fixed', $$delete from instruction_topic where instruction_id = pg_temp.i('i1')$$),
  ('proof_fixed', $$update instruction set content = 'etwas anderes' where id = pg_temp.i('i1')$$),
  ('proof_fixed', $$update instruction set conducted_by = 'jemand' where id = pg_temp.i('i1')$$),
  ('proof_fixed', $$update instruction_topic set instruction_id = pg_temp.i('i4') where instruction_id = pg_temp.i('i1')$$),
  ('proof_fixed', $$update instruction_participant set instruction_id = pg_temp.i('i1') where instruction_id = pg_temp.i('i4')$$),
  ('proof_fixed', $$update inspection set next_due_on = '2028-01-31' where id = pg_temp.i('q4')$$),
  ('proof_fixed', $$update inspection set result = 'ok', defect = null where id = pg_temp.i('q4')$$),
  ('signed_without_sheet', $$update instruction_participant set signed = true where instruction_id = pg_temp.i('i4')$$),
  ('participant_signed', $$update instruction_participant set signed = true where instruction_id = pg_temp.i('i3') and not present$$),
  ('instruction_when', $$insert into instruction (organization_id, kind) values (pg_temp.i('org'), 'instruction')$$),
  ('instruction_sheet', $$insert into instruction (organization_id, kind, planned_for, sheet_file_id) values (pg_temp.i('org'), 'instruction', '2027-04-01', pg_temp.i('f_rec'))$$),
  ('instruction_month', $$insert into instruction (organization_id, kind, held_on, held_precision) values (pg_temp.i('org'), 'instruction', '2026-03-10', 'month')$$),
  ('inspection_next', $$insert into inspection (organization_id, plan_id, done_on, result, next_due_on) values (pg_temp.i('org'), pg_temp.i('n3'), '2027-03-01', 'ok', '2027-03-01')$$),
  ('inspection_defect', $$insert into inspection (organization_id, plan_id, done_on, result) values (pg_temp.i('org'), pg_temp.i('n3'), '2027-03-01', 'defect')$$),
  ('inspection_signed', $$insert into inspection (organization_id, plan_id, done_on, result, signed, inspector_name) values (pg_temp.i('org'), pg_temp.i('n3'), '2027-03-01', 'ok', true, 'H. Birk')$$),
  ('defect_closed', $$update inspection set defect_closed_on = '2026-11-01', defect_closed_note = 'Hupe ersetzt' where id = pg_temp.i('q4')$$),
  ('version_frozen', $$update assessment_version set assessed_by = 'jemand' where id = pg_temp.i('v1')$$),
  ('version_frozen', $$delete from assessment where id = pg_temp.i('a1')$$),
  ('version_frozen', $$update hazard set description = 'anders' where version_id = pg_temp.i('v1')$$),
  ('version_frozen', $$insert into hazard (organization_id, version_id, position, source, description, needs_action) values (pg_temp.i('org'), pg_temp.i('v1'), 2, 1, 'neu', false)$$),
  ('version_frozen', $$update hazard set version_id = pg_temp.i('v2') where version_id = pg_temp.i('v1')$$),
  ('version_reason', $$insert into assessment_version (organization_id, assessment_id, number, origin) values (pg_temp.i('org'), pg_temp.i('a1'), 2, 'own')$$),
  ('version_released', $$insert into assessment_version (organization_id, assessment_id, number, origin, reason, released_at) values (pg_temp.i('org'), pg_temp.i('a1'), 2, 'own', 'neue Säge', now())$$),
  ('assessment_closed', $$update assessment set closed_on = '2027-03-01' where id = pg_temp.i('a1')$$),
  ('measure_checked', $$update measure set checked_on = '2027-01-19', checked_by = 'H. Birk', effective = true where id = pg_temp.i('m1')$$),
  ('measure_checked', $$update measure set checked_on = '2027-03-01', checked_by = 'H. Birk', effective = true where id = pg_temp.i('m2')$$),
  ('measure_checked', $$update measure set effective = true where id = pg_temp.i('m1')$$),
  ('measure_ineffective', $$update measure set checked_on = '2027-03-01', checked_by = 'H. Birk', effective = false where id = pg_temp.i('m1')$$),
  ('measure_done_file', $$update measure set done_file_id = pg_temp.i('f_wp') where id = pg_temp.i('m2')$$),
  ('measure_who', $$update measure set responsible_name = null where id = pg_temp.i('m2')$$),
  ('measure_replaces', $$update measure set replaces_id = id where id = pg_temp.i('m2')$$),
  ('measure_hazard', $$insert into measure (organization_id, hazard_key, text, responsible_name, due_on) values (pg_temp.i('org'), pg_temp.i('h1'), 'x', 'y', '2027-04-01')$$),
  ('appointment_who', $$insert into appointment (organization_id, kind, starts_on, form) values (pg_temp.i('org'), 'physician', '2027-01-01', 'text')$$),
  ('appointment_scope', $$insert into appointment (organization_id, kind, external_name, starts_on, form) values (pg_temp.i('org'), 'delegated_duties', 'Muster Meister', '2027-01-01', 'written')$$),
  ('appointment_period', $$insert into appointment (organization_id, kind, external_name, starts_on, ends_on, form) values (pg_temp.i('org'), 'physician', 'Dr. Muster', '2027-01-01', '2026-01-01', 'text')$$),
  ('employment_period', $$update employment set ends_on = '2014-01-01' where person_id = pg_temp.i('jo')$$),
  ('activity_maternity', $$update activity set maternity_checked_on = null where id = pg_temp.i('act')$$),
  ('profile_deputy', $$update safety_profile set digest_deputy_id = digest_user_id$$);
do $$
declare r record; got text; n int := 0;
begin
  for r in select * from refusal loop
    got := null;
    begin
      execute r.statement;
    exception when check_violation or unique_violation then
      get stacked diagnostics got = constraint_name;
    end;
    if got is distinct from r.constraint_name then raise exception 'expected %, got % for %', r.constraint_name, got, r.statement; end if;
    n := n + 1;
  end loop;
  raise notice '% refusals with the promised name', n;
end $$;

-- ---------- What must stay possible ----------
-- one draft at a time
insert into assessment_version (organization_id, assessment_id, number, origin, reason) values (pg_temp.i('org'), pg_temp.i('a1'), 2, 'own', 'neue Säge');
do $$ begin
  insert into assessment_version (organization_id, assessment_id, number, origin, reason) values (pg_temp.i('org'), pg_temp.i('a1'), 3, 'own', 'noch eine');
  raise exception 'two drafts';
exception when unique_violation then null; end $$;
-- the sheet comes off, the tick goes with it, then the day can be corrected
insert into instruction_participant (organization_id, instruction_id, person_id) values (pg_temp.i('org'), pg_temp.i('i4'), pg_temp.i('jo'));
update instruction set sheet_file_id = pg_temp.i('f_rec') where id = pg_temp.i('i4');
do $$ declare got text; begin -- nobody said whether he was there, so there is nothing to tick
  update instruction_participant set signed = true where instruction_id = pg_temp.i('i4') and present is null;
  raise exception 'tick without attendance';
exception when check_violation then
  get stacked diagnostics got = constraint_name;
  if got <> 'participant_signed' then raise exception 'got %', got; end if;
end $$;
update instruction_participant set signed = true where instruction_id = pg_temp.i('i4') and present;
update instruction set sheet_file_id = null where id = pg_temp.i('i4');
delete from instruction_participant where instruction_id = pg_temp.i('i4') and present is null;
do $$ begin
  if (select bool_or(signed) from instruction_participant where instruction_id = pg_temp.i('i4')) then raise exception 'tick outlived the sheet'; end if;
end $$;
update instruction set held_on = '2027-01-21' where id = pg_temp.i('i4');
update instruction set held_on = '2027-01-20' where id = pg_temp.i('i4');
-- a proved record can be deleted as a whole; a closed defect leaves the proof alone; a confirmed deletion takes a released assessment
savepoint s;
delete from instruction where id = pg_temp.i('i1');
update inspection set defect_closed_on = '2027-03-16', defect_closed_note = 'Hupe ersetzt' where id = pg_temp.i('q4');
set local safety.retention = 'on';
delete from assessment where id = pg_temp.i('a1');
do $$ begin
  if exists (select 1 from hazard) or exists (select 1 from measure) then raise exception 'leftovers'; end if;
end $$;
rollback to s;
delete from assessment_version where released_at is null;
commit;
