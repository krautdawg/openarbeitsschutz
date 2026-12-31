-- OpenArbeitsschutz 1/3: roles, file purposes, business profile, activities, topics, intervals.
-- Days are `date`. Nothing here stores a due date or a health record.

-- ---------- Rights (modules: workplace = business, rules, assessments, measures; records = instructions, equipment) ----------

create or replace function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Leitung',
    '{"workplace":"write","records":"write","persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write"}', '{}'),
  (org, 'staff', 'Erfassung',
    '{"workplace":"read","records":"write","persons":"write","communication":"none","documents":"write","settings":"none","audit":"none","exports":"none","api":"none"}', '{}'),
  (org, 'reader', 'Lesezugriff',
    '{"workplace":"read","records":"read","persons":"read","communication":"none","documents":"read","settings":"none","audit":"none","exports":"none","api":"none"}', '{birth_date}')
  on conflict (organization_id, builtin_key) do nothing;
$$;
alter table role disable trigger role_builtin_immutable;
update role set permissions = permissions || '{"workplace":"write","records":"write"}', name = 'Leitung' where builtin_key = 'admin';
update role set permissions = permissions || '{"workplace":"read","records":"write","communication":"none"}', name = 'Erfassung' where builtin_key = 'staff';
update role set permissions = permissions || '{"workplace":"read","records":"read"}', restricted_fields = '{birth_date}' where builtin_key = 'reader';
alter table role enable trigger role_builtin_immutable;

-- Papers of the product carry the module that opens them (`folder` needs both); chassis routes serve `document` only.
alter table file drop constraint file_purpose_check;
alter table file add constraint file_purpose_check check (purpose in ('document', 'export', 'signature', 'workplace', 'records', 'folder'));
alter table job drop constraint job_kind_check;
alter table job add constraint job_kind_check check (kind in ('full_export', 'safety_folder'));
alter table organization alter column erase_after_months set default 36;

-- ---------- Business ----------

create table safety_profile (
  organization_id uuid primary key references organization(id),
  insurer text not null default 'unknown' check (insurer in
    ('unknown', 'vbg', 'bgn', 'bgw', 'bghm', 'bg_bau', 'bg_etem', 'bghw', 'bg_rci', 'bg_verkehr', 'svlfg', 'uk')),
  insurer_name text check (length(insurer_name) between 1 and 200),
  -- Vorschrift 2 counts a weighted yearly average, first aid counts who is present: two answers, never one number
  staff_weighted numeric(6, 2) check (staff_weighted >= 0),
  staff_present integer check (staff_present >= 0),
  works_council boolean,
  care_model text check (care_model in ('standard', 'alternative', 'competence_centre')),
  care_file_id uuid references file(id),
  keep_months integer not null default 36 check (keep_months between 24 and 240),
  digest_user_id uuid references app_user(id),
  digest_deputy_id uuid references app_user(id),
  agents_enabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_deputy check (digest_deputy_id is null or digest_deputy_id <> digest_user_id)
);
create trigger zz_bump_updated_at before update on safety_profile for each row execute function ov_bump_updated_at();

create table digest_sent (
  organization_id uuid not null references organization(id),
  user_id uuid not null references app_user(id) on delete cascade,
  week_of date not null,
  primary key (user_id, week_of)
);

-- Support and visits by occupational physician and safety specialist: that it happened, never what a person told them.
create table care_event (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('assessment_support', 'visit')),
  held_on date not null,
  provided_by text not null check (length(provided_by) between 1 and 200),
  file_id uuid references file(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index care_event_org_idx on care_event (organization_id, held_on desc);
create trigger zz_bump_updated_at before update on care_event for each row execute function ov_bump_updated_at();

create table appointment (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('physician', 'safety_specialist', 'first_aider', 'fire_helper', 'delegated_duties')),
  person_id uuid references person(id),
  external_name text check (length(external_name) between 1 and 200),
  starts_on date not null,
  ends_on date,
  form text not null check (form in ('written', 'text', 'none')),
  -- delegated duties: area of responsibility and powers, § 13 of the insurers' Vorschrift 1
  scope text check (length(scope) between 1 and 2000),
  file_id uuid references file(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointment_who check (num_nonnulls(person_id, external_name) = 1),
  constraint appointment_scope check (kind <> 'delegated_duties' or scope is not null),
  constraint appointment_period check (ends_on >= starts_on)
);
create index appointment_org_idx on appointment (organization_id, kind);
create trigger zz_bump_updated_at before update on appointment for each row execute function ov_bump_updated_at();
create trigger appointment_person_not_archived before insert on appointment for each row execute function ov_person_not_archived('person_id');

-- Duties version 1 does not keep: the place where they are kept, never a statement that one does not apply.
create table elsewhere_entry (
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('first_aid_log', 'accident_record', 'health_care_register', 'substance_register', 'operating_instructions')),
  place text not null check (length(place) between 1 and 200),
  updated_at timestamptz not null default now(),
  primary key (organization_id, kind)
);
create trigger zz_bump_updated_at before update on elsewhere_entry for each row execute function ov_bump_updated_at();

-- ---------- Activities, topics ----------

create table activity (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 120),
  -- § 10 (1) no. 2 MuSchG: a result per activity, never about a person
  maternity_result text check (maternity_result in ('no_measures', 'adaptation', 'not_possible')),
  maternity_checked_on date,
  ended_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_name_key unique (organization_id, name),
  constraint activity_maternity check ((maternity_result is null) = (maternity_checked_on is null))
);
create trigger zz_bump_updated_at before update on activity for each row execute function ov_bump_updated_at();

create table topic (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('instruction', 'qualification')),
  name text not null check (length(name) between 1 and 120),
  -- the ordinance that sets a maximum of twelve months: ArbStättV § 6 (4), BetrSichV § 12 (1), GefStoffV § 14 (2)
  frame text not null default 'none' check (frame in ('workplace', 'equipment', 'substances', 'none')),
  applies_to_all boolean not null default false,
  needs_signature boolean not null default false,
  ended_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint topic_name_key unique (organization_id, name),
  constraint topic_frame check (frame = 'none' or kind = 'instruction'),
  constraint topic_signature check (frame <> 'substances' or needs_signature)
);
create trigger zz_bump_updated_at before update on topic for each row execute function ov_bump_updated_at();

create function topic_fixed() returns trigger language plpgsql as $$
begin
  if new.kind <> old.kind or new.frame <> old.frame then
    raise exception 'kind and frame of a topic stay' using errcode = 'check_violation', constraint = 'topic_fixed';
  end if;
  return new;
end $$;
create trigger topic_fixed before update on topic for each row execute function topic_fixed();

create table activity_topic (
  organization_id uuid not null references organization(id),
  activity_id uuid not null references activity(id) on delete cascade,
  topic_id uuid not null references topic(id),
  primary key (activity_id, topic_id)
);
