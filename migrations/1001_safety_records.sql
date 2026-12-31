-- OpenArbeitsschutz 2/3: people, instructions, equipment, inspections, intervals.

create table employment (
  person_id uuid primary key references person(id),
  organization_id uuid not null references organization(id),
  kind text not null default 'employee' check (kind in ('employee', 'owner')),
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employment_period check (ends_on >= starts_on)
);
create index employment_org_idx on employment (organization_id);
create trigger zz_bump_updated_at before update on employment for each row execute function ov_bump_updated_at();

create table person_activity (
  organization_id uuid not null references organization(id),
  person_id uuid not null references person(id),
  activity_id uuid not null references activity(id),
  primary key (person_id, activity_id)
);

-- A topic for one person on top of the activity. `undated`: a list said "yes" without a day (stays until a dated entry exists).
create table person_topic (
  organization_id uuid not null references organization(id),
  person_id uuid not null references person(id),
  topic_id uuid not null references topic(id),
  undated boolean not null default false,
  primary key (person_id, topic_id)
);

-- One instruction of a group, or one certificate of a person (kind of its topics).
create table instruction (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('instruction', 'qualification')),
  -- before the work starts, on schedule, or because something changed or happened
  occasion text check (occasion in ('first', 'repeat', 'event')),
  planned_for date,
  held_on date,
  held_precision text not null default 'day' check (held_precision in ('day', 'month')),
  conducted_by text check (length(conducted_by) between 1 and 200),
  content text check (length(content) <= 4000),
  oral boolean not null default false,
  sheet_file_id uuid references file(id),
  via_agent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint instruction_when check (planned_for is not null or held_on is not null),
  constraint instruction_month check (held_precision = 'day' or extract(day from held_on) = 1),
  constraint instruction_sheet check (sheet_file_id is null or held_on is not null)
);
create index instruction_org_idx on instruction (organization_id, held_on desc);
create trigger zz_bump_updated_at before update on instruction for each row execute function ov_bump_updated_at();

create table instruction_topic (
  organization_id uuid not null references organization(id),
  instruction_id uuid not null references instruction(id) on delete cascade,
  topic_id uuid not null references topic(id),
  primary key (instruction_id, topic_id)
);
create index instruction_topic_topic_idx on instruction_topic (topic_id);

create table instruction_participant (
  organization_id uuid not null references organization(id),
  instruction_id uuid not null references instruction(id) on delete cascade,
  person_id uuid not null references person(id),
  present boolean,
  -- a person saw this signature on the stored sheet
  signed boolean not null default false,
  primary key (instruction_id, person_id),
  -- `present` is null while planned, and a check that yields null would pass
  constraint participant_signed check (not signed or present is true)
);
create index instruction_participant_person_idx on instruction_participant (person_id);
create trigger participant_person_not_archived before insert on instruction_participant for each row execute function ov_person_not_archived('person_id');

create function instruction_topic_kind() returns trigger language plpgsql as $$
begin
  if (select kind from topic where id = new.topic_id) <> (select kind from instruction where id = new.instruction_id) then
    raise exception 'topic kind differs' using errcode = 'check_violation', constraint = 'instruction_topic_kind';
  end if;
  return new;
end $$;
create trigger instruction_topic_kind before insert or update on instruction_topic for each row execute function instruction_topic_kind();

-- What a stored proof shows does not change under it: take the proof off first (audited), then correct.
create function instruction_proved() returns trigger language plpgsql as $$
begin
  if old.sheet_file_id is not null and new.sheet_file_id is not null
     and (new.held_on, new.held_precision, new.kind, new.occasion, new.conducted_by, new.content, new.oral)
         is distinct from (old.held_on, old.held_precision, old.kind, old.occasion, old.conducted_by, old.content, old.oral) then
    raise exception 'instruction % has a proof', old.id using errcode = 'check_violation', constraint = 'proof_fixed';
  end if;
  if new.sheet_file_id is distinct from old.sheet_file_id then
    update instruction_participant set signed = false where instruction_id = new.id and signed;
  end if;
  return new;
end $$;
create trigger instruction_proved before update on instruction for each row execute function instruction_proved();

create function instruction_line_proved() returns trigger language plpgsql as $$
declare proved boolean; line record;
begin
  line := case when tg_op = 'DELETE' then old else new end;
  -- both ends of an update: a line must not leave a proved record either
  select bool_or(sheet_file_id is not null) into proved from instruction where id in (old.instruction_id, new.instruction_id);
  if proved is null then return line; end if; -- the record itself is being deleted
  if tg_table_name = 'instruction_participant' and tg_op <> 'DELETE' then
    if new.signed and not proved then
      raise exception 'no sheet' using errcode = 'check_violation', constraint = 'signed_without_sheet';
    end if;
    if tg_op = 'UPDATE' and (new.instruction_id, new.person_id, new.present) is not distinct from (old.instruction_id, old.person_id, old.present) then return new; end if;
  end if;
  if proved then
    raise exception 'instruction % has a proof', line.instruction_id using errcode = 'check_violation', constraint = 'proof_fixed';
  end if;
  return line;
end $$;
create trigger instruction_line_proved before insert or update or delete on instruction_topic for each row execute function instruction_line_proved();
create trigger instruction_line_proved before insert or update or delete on instruction_participant for each row execute function instruction_line_proved();

-- ---------- Equipment ----------

create table equipment (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  number text check (length(number) between 1 and 60),
  name text not null check (length(name) between 1 and 200),
  location text check (length(location) between 1 and 120),
  pieces integer not null default 1 check (pieces between 1 and 1000),
  -- installations needing supervision: records stay for the whole period of use, § 17 (1) BetrSichV
  supervised boolean not null default false,
  retired_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index equipment_number_key on equipment (organization_id, number) where number is not null;
create trigger zz_bump_updated_at before update on equipment for each row execute function ov_bump_updated_at();

create table inspection_plan (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  equipment_id uuid not null references equipment(id),
  name text not null check (length(name) between 1 and 120),
  needs_signature boolean not null default true,
  first_due_on date,
  ended_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plan_name_key unique (equipment_id, name)
);
create trigger zz_bump_updated_at before update on inspection_plan for each row execute function ov_bump_updated_at();

create table inspection (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  plan_id uuid not null references inspection_plan(id),
  done_on date not null,
  done_precision text not null default 'day' check (done_precision in ('day', 'month')),
  scope text check (length(scope) <= 1000),
  result text not null check (result in ('ok', 'defect')),
  defect text check (length(defect) between 1 and 1000),
  defect_closed_on date,
  defect_closed_note text check (length(defect_closed_note) between 1 and 1000),
  inspector_name text check (length(inspector_name) between 1 and 200),
  -- the next day as the report states it: § 14 (5) BetrSichV counts from the old due month, so a late test must not move it
  next_due_on date,
  file_id uuid references file(id),
  signed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inspection_next check (next_due_on > done_on),
  constraint inspection_month check (done_precision = 'day' or extract(day from done_on) = 1),
  constraint inspection_defect check ((result = 'defect') = (defect is not null)),
  constraint defect_closed check (defect_closed_on is null or (result = 'defect' and defect_closed_note is not null and defect_closed_on >= done_on)),
  constraint inspection_signed check (not signed or (file_id is not null and inspector_name is not null))
);
create index inspection_plan_idx on inspection (plan_id, done_on desc);
create trigger zz_bump_updated_at before update on inspection for each row execute function ov_bump_updated_at();

create function inspection_proved() returns trigger language plpgsql as $$
begin
  if old.file_id is not null and new.file_id is not null
     and (new.plan_id, new.done_on, new.done_precision, new.scope, new.result, new.defect, new.inspector_name, new.next_due_on)
         is distinct from (old.plan_id, old.done_on, old.done_precision, old.scope, old.result, old.defect, old.inspector_name, old.next_due_on) then
    raise exception 'inspection % has a proof', old.id using errcode = 'check_violation', constraint = 'proof_fixed';
  end if;
  return new;
end $$;
create trigger inspection_proved before update on inspection for each row execute function inspection_proved();

-- ---------- Intervals ----------

-- The rule of a topic, of an inspection plan or (both null) of the support with the assessment. The one with the latest
-- valid_from up to today counts. Rows are added, never changed: the file shows which rule applied when, and who set it.
create table interval_rule (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  topic_id uuid references topic(id) on delete cascade,
  plan_id uuid references inspection_plan(id) on delete cascade,
  valid_from date not null,
  months integer check (months between 1 and 240),
  once boolean not null default false,
  basis text not null check (basis in ('statute', 'insurer', 'guide', 'own')),
  source_label text check (length(source_label) between 3 and 300),
  source_url text check (source_url ~ '^https://' and length(source_url) <= 500),
  read_on date,
  -- the catalogue row it was copied from: shows a value of another insurer after the business changed its own
  catalogue_id text check (length(catalogue_id) between 1 and 60),
  reason text check (length(reason) between 3 and 500),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  constraint interval_subject check (num_nonnulls(topic_id, plan_id) <= 1),
  constraint interval_months check (once = (months is null)),
  constraint interval_basis check (case when basis = 'own' then reason is not null else source_label is not null end),
  constraint interval_day_key unique nulls not distinct (organization_id, topic_id, plan_id, valid_from)
);

create function interval_statute() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'interval rules are added, not changed' using errcode = 'check_violation', constraint = 'interval_fixed';
  end if;
  if new.topic_id is not null and (new.once or new.months > 12) and (select frame from topic where id = new.topic_id) <> 'none' then
    raise exception 'more than the ordinance allows' using errcode = 'check_violation', constraint = 'interval_above_statute';
  end if;
  return new;
end $$;
create trigger interval_statute before insert or update on interval_rule for each row execute function interval_statute();

-- ---------- Import ----------

create table import_run (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('people', 'equipment')),
  state text not null default 'preview' check (state in ('preview', 'done', 'undone')),
  file_name text not null check (length(file_name) between 1 and 255),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  header text[] not null,
  mapping jsonb not null default '{}',
  -- ids of what the run created, by table: what an undo removes
  created jsonb not null default '{}',
  created_by uuid references app_user(id),
  committed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger zz_bump_updated_at before update on import_run for each row execute function ov_bump_updated_at();

create table import_row (
  organization_id uuid not null references organization(id),
  run_id uuid not null references import_run(id) on delete cascade,
  row_no integer not null,
  raw text[],
  skip boolean not null default false,
  primary key (run_id, row_no)
);
