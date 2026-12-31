-- OpenArbeitsschutz: what the reviews before the first release asked for.

-- Cranes, liquid gas plants and stage machinery: Annex 3 BetrSichV keeps their records for the whole period of use.
alter table equipment add column annex3 boolean not null default false;

-- Whether the content opens as pages for the folder (pdf/safety/sandbox.ts); null = nobody has looked yet.
alter table file add column opens boolean;

-- Which activities a released version was about. An activity added afterwards was assessed by nobody.
create table version_activity (
  organization_id uuid not null references organization(id),
  version_id uuid not null references assessment_version(id) on delete cascade,
  activity_id uuid not null references activity(id),
  primary key (version_id, activity_id)
);
insert into version_activity (organization_id, version_id, activity_id)
  select v.organization_id, v.id, a.activity_id from assessment_version v join assessment_activity a on a.assessment_id = v.assessment_id where v.released_at is not null;
create trigger version_activity_frozen before insert or update or delete on version_activity for each row execute function hazard_frozen();

create function version_activities() returns trigger language plpgsql as $$
begin
  if old.released_at is null and new.released_at is not null then
    -- the row itself still counts as a draft here, so the frozen trigger lets these in
    insert into version_activity (organization_id, version_id, activity_id) select new.organization_id, new.id, activity_id from assessment_activity where assessment_id = new.assessment_id;
  end if;
  return new;
end $$;
create trigger version_activities before update on assessment_version for each row execute function version_activities();
