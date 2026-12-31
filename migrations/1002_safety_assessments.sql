-- OpenArbeitsschutz 3/3: risk assessments with frozen versions, measures.

create table assessment (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  title text not null check (length(title) between 1 and 200),
  review_on date,
  closed_on date,
  delete_after date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assessment_closed check ((closed_on is null) = (delete_after is null) and (delete_after is null or delete_after >= closed_on))
);
create index assessment_org_idx on assessment (organization_id);
create trigger zz_bump_updated_at before update on assessment for each row execute function ov_bump_updated_at();

create table assessment_activity (
  organization_id uuid not null references organization(id),
  assessment_id uuid not null references assessment(id) on delete cascade,
  activity_id uuid not null references activity(id),
  primary key (assessment_id, activity_id)
);

create table assessment_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  assessment_id uuid not null references assessment(id) on delete cascade,
  number integer not null check (number >= 1),
  -- own: the plain form of the app; file: the result of another tool, stored unchanged
  origin text not null check (origin in ('own', 'file')),
  tool text check (length(tool) between 1 and 200),
  file_id uuid references file(id),
  assessed_on date,
  assessed_by text check (length(assessed_by) between 1 and 300),
  reason text check (length(reason) between 3 and 500),
  released_at timestamptz,
  released_by_label text,
  -- what was frozen: the generated PDF (own), or the file itself
  frozen_file_id uuid references file(id),
  frozen_sha256 text check (frozen_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint version_number_key unique (assessment_id, number),
  constraint version_reason check (number = 1 or reason is not null),
  constraint version_released check (released_at is null or
    (released_by_label is not null and frozen_file_id is not null and frozen_sha256 is not null and assessed_on is not null and assessed_by is not null))
);
create unique index version_one_draft on assessment_version (assessment_id) where released_at is null;
create trigger zz_bump_updated_at before update on assessment_version for each row execute function ov_bump_updated_at();

create table hazard (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  version_id uuid not null references assessment_version(id) on delete cascade,
  -- the same hazard keeps its key from version to version, so measures stay attached and are never doubled
  key uuid not null default uuidv7(),
  position integer not null,
  -- the six sources of § 5 (3) ArbSchG
  source smallint not null check (source between 1 and 6),
  description text not null check (length(description) between 1 and 1000),
  needs_action boolean not null,
  constraint hazard_key unique (version_id, key)
);

create table measure (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  assessment_id uuid references assessment(id) on delete cascade,
  hazard_key uuid,
  -- the measure that did not work and is followed up by this one: that one then leaves the due list
  replaces_id uuid references measure(id) on delete set null,
  text text not null check (length(text) between 1 and 1000),
  level text check (level in ('substitution', 'technical', 'organisational', 'personal')),
  responsible_person_id uuid references person(id),
  responsible_name text check (length(responsible_name) between 1 and 200),
  due_on date not null,
  done_on date,
  done_file_id uuid references file(id),
  checked_on date,
  checked_by text check (length(checked_by) between 1 and 200),
  effective boolean,
  check_note text check (length(check_note) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint measure_who check (num_nonnulls(responsible_person_id, responsible_name) = 1),
  constraint measure_replaces check (replaces_id <> id),
  constraint measure_hazard check (hazard_key is null or assessment_id is not null),
  constraint measure_done_file check (done_file_id is null or done_on is not null),
  constraint measure_checked check (num_nonnulls(checked_on, checked_by, effective) in (0, 3) and (checked_on is null or checked_on >= done_on and done_on is not null)),
  constraint measure_ineffective check (effective is distinct from false or check_note is not null)
);
create index measure_org_idx on measure (organization_id, due_on);
create trigger zz_bump_updated_at before update on measure for each row execute function ov_bump_updated_at();

-- A released version never changes. It goes only with its assessment, and only through the confirmed deletion
-- (`safety.retention`, set inside that transaction). Deleting a whole organisation runs with triggers off (tenantPurge.ts).
create function version_frozen() returns trigger language plpgsql as $$
begin
  if old.released_at is not null and coalesce(current_setting('safety.retention', true), '') <> 'on' then
    raise exception 'version % is released', old.id using errcode = 'check_violation', constraint = 'version_frozen';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger version_frozen before update or delete on assessment_version for each row execute function version_frozen();

create function hazard_frozen() returns trigger language plpgsql as $$
begin
  -- both ends of an update: a hazard must not leave a released version either
  if exists (select 1 from assessment_version where id in (old.version_id, new.version_id) and released_at is not null) then
    raise exception 'version is released' using errcode = 'check_violation', constraint = 'version_frozen';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger hazard_frozen before insert or update or delete on hazard for each row execute function hazard_frozen();
