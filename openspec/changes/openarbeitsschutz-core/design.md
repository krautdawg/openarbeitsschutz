# Design: openarbeitsschutz-core

## Context

The app is a clone of the suite chassis (`f5b7a72`): accounts, roles, persons, documents, tasks, mail, audit, GDPR, jobs, demo, MCP and landing page exist. This change adds the domain. Looks come from `DESIGN.md`,
`PRODUCT.md` and `docs/design/`; where a prototype and this file disagree about data, rules, words or scope, this file wins (section 6.1 lists the known cases).

Users: the owner of a business with 1 to 20 employees in Germany, a part-time office helper, and a foreman who records an instruction on the phone. Little happens in most weeks, so the app must come to them by mail.

Sources: `legal.md` (L), `product.md` (P), `competition/feature-matrix.md` (M) in the suite folder `research/openarbeitsschutz/`. The paragraphs behind the built-in periods were opened again at gesetze-im-internet.de on
29.12.2026: ArbSchG § 5 (3), § 6; ArbStättV § 6; BetrSichV §§ 12, 14, 16, 17; GefStoffV § 14; JArbSchG §§ 2, 29; MuSchG § 10. The insurer rows of 3.2, ASR A2.2 and TRGS 555 were compared with the saved PDFs on the same day. "**[A]**" marks an assumption that no source settles; all are repeated under Open Questions.

## Goals / Non-Goals

**Goal, one sentence:** for every person and every piece of equipment you see which proof is on file, which is missing and when the next one is due; an entry counts only when date and proof are there.

**Non-Goals:** everything under "Nicht in dieser Änderung" in the proposal. The app never says that a business meets a duty, that a duty does not apply, or that an assessment is right.

## Decisions

- **D1 One organisation = one business.** Location is a text on the equipment. Separate standings per site are a later step.
- **D2 No health data in version 1.** First-aid log, accident record and health-care register stay out. They are duties of many businesses, so `elsewhere_entry` asks where each is kept, and an empty answer is a gap in the list and in the folder.
  This lowers the security bar of the hosted edition from health data to ordinary staff data.
- **D3 The substance register is cut too.** M calls it "must, last slice, first to be cut"; it is no gap that the research proved. It is one of the "elsewhere" kinds; the *instruction* on hazardous substances is in, because signature proof is the core.
- **D4 A due date is computed, never stored.** One pure function, `statusOf` (3.1), used by server and web.
- **D5 Intervals are dated rows, not constants** (`interval_rule`). The row with the latest `valid_from` up to today counts. Rows are added, never changed. A rule for 1 April 2027 can be entered today; it takes effect by itself.
- **D6 Every interval says who set it:** `statute`, `insurer`, `guide`, `own`. An own decision needs a reason, all others a source. A topic framed by an ordinance refuses more than twelve months (`interval_above_statute`), whatever an insurer allows.
- **D7 The catalogue holds only what was read** (3.2): four statute periods, VBG, BGN, BGW, one technical rule, one model text marked as such. For any other insurer the page says "Für diesen Unfallversicherungsträger sind keine Werte hinterlegt".
  Choosing a catalogue row copies it with source, date and `catalogue_id`; a later release never changes a customer's rule.
- **D8 Proof means a stored file.** For an ordinary topic the file is the proof for everyone present. Where a signature is needed, a person also ticks who signed on the stored sheet. No signature on screen: § 14 (2) GefStoffV asks for a signature, and a
  finger on a phone does not replace writing (L rule 9). A tick says "I saw this signature", nothing more. For an inspection the label is "Unterschrift oder elektronische Signatur gesehen" (§ 14 (7) no. 4 BetrSichV).
- **D9 What a proof shows does not change under it.** Day, occasion, topics, content, instructor, "oral", people, result and the next day stated on a report are locked while a file is attached (`proof_fixed`): people signed for content and day (§ 14 (2) GefStoffV). Taking it off is a logged step and clears the ticks.
- **D10 Instructions and certificates share one table.** A certificate is an instruction record of the kind `qualification`. One query finds the latest entry of a person per topic.
- **D11 A topic reaches a person** in three ways: it applies to all employees, to an activity of the person, or to the person alone. An owner (`employment.kind = 'owner'`) gets only what is assigned to him.
- **D12 Minors:** under 18 every instruction (kind `instruction`, not a certificate) is due after six months at the latest (§ 29 (2) JArbSchG). If the 18th birthday comes on or before that half-year day, the ordinary interval counts. The half-year day holds without a rule and beside "einmalig" too. **[A]**
- **D13 Birth date only while it changes a date.** Accepted for people under 18 only; needed while the 18th birthday lies more than six months ahead, or while the half-year day of a latest instruction lies before that birthday; otherwise proposed for deletion. A new minor without an instruction therefore keeps it.
- **D14 An open defect outranks every date.** A new inspection does not close it; a person does, with day and note.
- **D15 Release freezes.** A released version keeps its text and one PDF with checksum. A change is a new version with a reason. Measures hang on the assessment and on the key of the hazard, so a new version never doubles them.
- **D16 Done and effective are two facts** with two dates and two people. Neither can lie in the future. "Not effective" needs a note.
- **D17 The folder is one PDF** (chassis already has `pdf-lib`), made by a background job that checks both rights again, with a list of gaps. The person sees the contents first.
- **D18 Deletion is proposed, confirmed, logged as numbers.** Nothing disappears by itself, nothing is kept without a rule.
- **D19 Agents are off by default** and may only plan an instruction or write a task (section 5).
- **D20 Size:** above 20 (weighted) the setup says that further duties begin which version 1 does not track. It blocks nothing and never says which duties apply.
- **D21 A stated next day beats our sum if it is earlier.** For cranes and other equipment of Annex 2 sections 2 to 4 and Annex 3 the next period starts with the old due month, not with a late test (§ 14 (5) BetrSichV, for supervised installations through § 16 (3)), and a tester may ask for a shorter one.
  `regulatedDue` (3.1) works that out for equipment marked `supervised` or `annex3`: from the day that was due, or from an inspection before it (with a period above two years only when it was more than two months early). `inspection.next_due_on` takes the day the report states, and the earlier day counts; for this equipment the form asks for it.
  Not rebuilt: equipment that was out of service on the due day starts anew with the inspection (sentence 5). There the app names an earlier day than the ordinance.

## 1. Database schema

The first three files in `migrations/` of this change are the tested wording. L0 moves them with `git mv` to `/migrations`. The SQL is binding; this table explains it.

| File | Tables |
|---|---|
| `1000_safety_access.sql` | roles, file purposes `workplace`, `records`, `folder`, job kind `safety_folder`; `safety_profile`, `digest_sent`, `care_event`, `appointment`, `elsewhere_entry`, `activity`, `topic`, `activity_topic` |
| `1001_safety_records.sql` | `employment`, `person_activity`, `person_topic`, `instruction`, `instruction_topic`, `instruction_participant`, `equipment`, `inspection_plan`, `inspection`, `interval_rule`, `import_run`, `import_row` |
| `1002_safety_assessments.sql` | `assessment`, `assessment_activity`, `assessment_version`, `hazard`, `measure` |
| `1003_safety_review.sql` | `version_activity` (which activities a released version was about, written and frozen by the release), `equipment.annex3`, `file.opens` |

Days are `date`. A day known only as a month is stored as its first day with precision `month`. Periods are whole months (1 to 240).
`interval_rule` belongs to a topic, to an inspection plan, or (both null) to the support with the assessment.

### 1.1 Named rules and their problems

`src/server/safety/refusals.ts` maps each constraint to a problem type (underscore becomes hyphen), German and English. `errorHandler` asks this map before its own list.

| Constraint | HTTP | Meaning for the user |
|---|---|---|
| `interval_above_statute` | 422 | The ordinance named in the text allows at most twelve months |
| `interval_months`, `interval_basis` | 422 | Field errors: number or "einmalig"; source or reason |
| `interval_day_key` | 409 | A rule for this day exists; the route replaces it only when `valid_from` is today or later |
| `interval_fixed`, `interval_subject` | 500 | Programming error |
| `topic_fixed` | 409 | Kind and ordinance of a topic stay; create a new topic |
| `topic_signature`, `topic_frame`, `instruction_topic_kind` | 422 | Field errors |
| `proof_fixed` | 409 | A proof is attached. Take it off first, then correct |
| `signed_without_sheet`, `inspection_signed`, `participant_signed` | 422 | A signature can only be ticked on a stored sheet, for someone present, for a named inspector |
| `instruction_when`, `instruction_sheet`, `instruction_month`, `inspection_month`, `inspection_next`, `inspection_defect`, `defect_closed` | 422 | Field errors |
| `version_frozen` | 409 | Released. Start a new version |
| `version_one_draft` | 409 | There is already a draft; continue it |
| `version_reason`, `version_released` | 422 | Reason, day and people of the assessment are missing |
| `measure_who`, `measure_checked`, `measure_ineffective`, `measure_done_file`, `measure_hazard`, `measure_replaces` | 422 | Field errors |
| `assessment_closed`, `activity_maternity`, `appointment_who`, `appointment_scope`, `appointment_period`, `employment_period`, `profile_deputy` | 422 | Field errors |
| `activity_name_key`, `topic_name_key`, `plan_name_key`, `equipment_number_key` | 409 | The name or number exists |

**Rules the database does not hold**, so routes and tests must:

- every referenced id belongs to the organisation (people, topics, activities, files, users);
- `held_on`, `done_on`, `checked_on`, `defect_closed_on`, `completedOn` are not after `orgToday`;
- a file is linked only with the purpose of its module; an instruction on substances is held only with `oral`, content and instructor;
- a hazard that needs action has a measure before release; a file version has its file;
- a new `valid_from` is today or later;
- replacing the file of an inspection always sets `signed` anew: the route requires the field, a tick for the old report never survives;
- a person with a running employment is not archived.

### 1.2 Files

- `POST /safety-files` stores raw bytes with purpose `workplace` or `records` as `temporary`; linking them sets `document`. An upload nobody links goes with the chassis sweep after seven days.
- Allowed by magic bytes: PDF, JPEG, PNG; for assessments also DOCX and XLSX. 20 MB. The web app scales a photo to 2000 px and re-encodes it as JPEG, which also drops the position data; the server refuses JPEG with a GPS block.
- `GET /safety-files/:id` asks for read access to exactly that module. `folder` needs both. The chassis routes stay on `document`.
- One file may prove several records. It is deleted when the last link goes.
- Upload hint next to every button: no medical certificates, no sick notes, no findings.

### 1.3 Data protection

- **Art. 15 export** (`ART15_TABLES`): `employment`, `person_activity`, `person_topic`, `instruction_participant` with day and topics, `appointment`, `measure` (responsible person). Other participants are counted, not named.
  A stored sheet is named, not included, because it carries other people's signatures.
- **Anonymise is blocked** by: running employment, running appointment, an open measure of the person, an instruction record younger than `keep_months`. Each blocker names the day it ends.
- **Anonymise removes** `person_topic`, `person_activity`, the days in `employment`; the participant rows stay with the empty person. Files of purpose `folder` go with the full exports. Sheets, frozen PDFs and the text fields `conducted_by`, `inspector_name`, `assessed_by`,
  `checked_by` stay until their own deletion; the answer says so.
- **Chassis changes:** `note` leaves person input, output, page, `RESTRICTABLE_FIELDS` and the reader role; `POST /persons/:id/archive` refuses while an employment runs (409 `still-employed`), else a person would vanish from the due list; person files leave API and page; `birthDate` is refused at 18 or older (422 `birth-date-adult`). Custom fields stay with the hint "keine Gesundheitsdaten".
- **Log:** the request log writes the path only (names in search words), and `errorForLog` keeps Postgres `detail` out. Both come from openjagdgenossenschaft.
- **Papers for the controller** in `docs/`: own sample entry for the record of processing (Art. 30, the exemption for small firms does not apply, L 9 no. 7) and own sample information for employees (Art. 13).

## 2. API

All paths under `/api/v1`; operation ids in the chassis form. Right = module and level. Marks: **S** fresh confirmation, **H** hidden from agents, **A** an agent may write it, **I** idempotency key, **R** raw bytes.
Every write and its audit event share one transaction. PATCH needs `If-Match`. Lists: 50 rows, at most 200, cursor. Every write without **A** is for people only.

**Core** (L0: `src/server/routes/safety/core.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| POST `/safety-files` | write on `module` | H R | `?module=workplace or records` → id |
| POST `/safety-files/sample` | same | H I | demo only: an invented signed sheet, because uploads are locked there |
| GET `/safety-files/:id` | module of the file | H | bytes |

**Business and rules** (l1: `business.ts`, `care.ts`, `topics.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET, PATCH `/business` | workplace:read, write | | profile, recipients of the mail, `keepMonths` |
| PUT `/business/agents` | settings:write | S H | `enabled, understood: true` |
| GET `/gaps` | workplace:read | | what is not entered: key, text, source, link (3.3) |
| GET, POST `/care-events`, PATCH, DELETE `/care-events/:id` | workplace:read, write | I | `kind, heldOn, providedBy, fileId` |
| GET, POST `/appointments`, PATCH `/appointments/:id` | workplace:read, write | I | `kind, personId or externalName, scope, startsOn, endsOn, form, fileId`; `scope` (area and powers) is required for delegated duties |
| GET `/elsewhere`, PUT `/elsewhere/:kind` | workplace:read, write | | `place` (null = not entered) |
| GET, POST `/activities`, PATCH `/activities/:id` | workplace:read, write | I | `name, topicIds[], maternityResult, maternityCheckedOn, endedOn` |
| GET, POST `/topics`, PATCH `/topics/:id` | workplace:read, write | I | `kind, name, frame, appliesToAll, needsSignature`; with current, future and past rules |
| GET `/interval-catalogue` | workplace:read | | rows of 3.2, those of the own insurer first |
| POST `/topics/:id/intervals`, POST `/business/care-intervals` | workplace:write | I | `validFrom` and either `catalogueId` or `months or once, basis, sourceLabel, sourceUrl, readOn, reason`; `preview: true` writes nothing → the entries whose due date changes, before and after |

**People and instructions** (l2: `employees.ts`, `instructions.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET `/employees`, `/employees/:id` | records:read | | name, activities, standing per topic (3.1); left people with `?left=true` |
| POST `/employees` | persons:write | I | `firstName, lastName` or `personId` of a contact, `startsOn, kind, birthDate?, activityIds[]`; asks `assertCanAdd('employee')` |
| PATCH `/employees/:id` | persons:write | | days, kind; also for a person who comes back (unarchive first, one employment row per person) |
| PUT `/employees/:id/activities`, `/employees/:id/topics` | records:write | | full lists |
| POST `/employees/:id/leave` | persons:write | | `endsOn`; a day in the past archives the person at once, a later one appears in the due list as "Austritt abschließen" |
| GET `/instructions`, `/instructions/:id` | records:read | | planned and held, people, topics, proof |
| POST `/instructions`, PATCH `/instructions/:id` | records:write | A I | `plannedFor, occasion, topicIds[], personIds[], content, conductedBy`; `absentFrom` copies the absentees of a held one. Agents only while planned; sets `via_agent` |
| POST `/instructions/:id/hold` | records:write | | `heldOn, occasion, conductedBy, content, oral, presentIds[]`; everyone else becomes absent |
| DELETE `/instructions/:id` | records:write | | without proof only |
| GET `/instructions/:id/sheet.pdf` | records:read | H | list to sign |
| PUT `/instructions/:id/proof` | records:write | | `fileId, signedPersonIds[]` |
| DELETE `/instructions/:id/proof` | records:write | S | `reason` |
| POST `/instructions/proofs` | records:write | I | `fileId, instructionIds[]`: one list for several days, without signature ticks |
| POST `/qualifications` | records:write | I | `personId, topicId, completedOn, provider, fileId?` |

**Equipment and import** (l3: `equipment.ts`, `imports.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET, POST `/equipment`, GET, PATCH `/equipment/:id` | records:read, write | I | `number, name, location, pieces, supervised, annex3`, plans with standing |
| POST `/equipment/:id/retire` | records:write | | `retiredOn`; refused while a defect is open unless `defectNote` closes it |
| POST `/equipment/:id/plans`, PATCH `/inspection-plans/:id` | records:write | I | `name, needsSignature, firstDueOn, endedOn` |
| POST `/inspection-plans/:id/intervals` | records:write | I | as for topics |
| POST `/inspection-plans/:id/inspections`, PATCH `/inspections/:id` | records:write | I | `doneOn, precision, scope, result, defect, inspectorName, nextDueOn?, fileId?, signed?`; a report that names only a month = its last day |
| PUT, DELETE `/inspections/:id/proof` | records:write | S on DELETE | `fileId, signed` (both required) / `reason` |
| POST `/inspections/:id/close-defect` | records:write | | `closedOn, note` |
| GET `/equipment/inspection-sheet.pdf` | records:read | H | `planIds[]`: own sheet to fill in and sign |
| GET, POST `/imports` | records:write and persons:write | H R on POST | `?kind=people or equipment&fileName` → header, guessed mapping |
| POST `/imports/sample` | same | H I | `kind`; while there is no employee or equipment, or in the demo |
| GET `/imports/:id`, GET `/imports/:id/rows` | same | H | effects, questions, errors |
| PUT `/imports/:id/mapping`, PATCH `/imports/:id/rows/:rowNo` | same | H | columns to fields and topics; `skip` |
| POST `/imports/:id/commit` | same | H | `expected` (409 `import-changed`) |
| POST `/imports/:id/undo`, DELETE `/imports/:id` | same | S on undo, H | 409 `import-used` with the record in the way |

**Assessment and measures** (l4: `assessments.ts`, `measures.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET, POST `/assessments`, GET, PATCH `/assessments/:id` | workplace:read, write | I | `title, activityIds[], reviewOn`, versions, measures |
| POST `/assessments/:id/versions` | workplace:write | I | `origin, reason`; copies the hazards of the last own version with their keys |
| PATCH, DELETE `/assessment-versions/:id` | workplace:write | | draft only: `assessedOn, assessedBy, tool, fileId` |
| PUT `/assessment-versions/:id/hazards` | workplace:write | | full list `key?, source, description, needsAction` |
| POST `/assessment-versions/:id/release` | workplace:write | S | `expected, reviewOn` → frozen PDF and checksum; 409 `hazard-without-measure` names them |
| GET `/assessment-versions/:id/document.pdf` | workplace:read | H | "Entwurf" until released, then the frozen bytes |
| POST `/assessments/:id/close` | workplace:write | S | `closedOn, deleteAfter` |
| GET, POST `/measures`, PATCH, DELETE `/measures/:id` | workplace:read, write | I | `text, level, assessmentId, hazardKey, replacesId, responsible…, dueOn`; `replacesId` only for an ineffective one of the same assessment; DELETE only while open |
| POST `/measures/:id/done`, `/check`, `/reopen` | workplace:write | | `doneOn, fileId?` / `checkedOn, checkedBy, effective, note` / `reason` |

**Due list, folder, retention** (l5: `due.ts`, `folder.ts`, `retention.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET `/due` | workplace or records:read | | rows in the four groups of 3.1, only from modules the actor reads |
| GET `/folder/preview` | both read | H | sections, people, files, pages that cannot be embedded, gaps |
| POST `/folder` | both read | S H | `sections[]` → job |
| GET `/folder/:id` | both read | S H | PDF, seven days; each download is logged |
| GET `/retention` | workplace and records:write | H | proposals by type with the rule and its source |
| POST `/retention/delete` | both write | S H | `items[{type, id}], expected` |

Chassis routes changed: `GET /overview/counts` adds `due` (four numbers) and `setup.business`, `setup.people`, `setup.topics`, `setup.assessment`; `DEMO_LOCKED` adds `business/agents`; `Countable` adds `employee`; the raw upload rule in `app.ts` adds `safety-files` and `imports`.

## 3. Rules and engines

### 3.1 Standing (`src/shared/safety/status.ts`, L0)

`statusOf(input, today)` with `input`: latest entry (`on`, `precision`, `file`, `signed`, `nextDueOn`) or null, rule valid today (`months` or `once`) or null, `undated`, `startsOn`, `firstDueOn`, `birthDate`, `minorsRule` (instructions only), `needsSignature`, `openDefect`.
The latest entry is the newest day on which the person was present; ties go to the later row.

**Due day with an entry:** the earliest of the days that exist:

- entry + months with `addMonthsKeepDay` (same day, or the last of that month); with precision `month` the last day of the due month;
- entry + 6 months, if `minorsRule` and the 18th birthday is later than that day (D12);
- `nextDueOn`, the day the report states (D21).

"Einmalig" alone gives no day: lines 6, 7, 10 and 11 cannot apply. **Without an entry** the due day is `firstDueOn` (a plan) or the start of a person if it is still to come. A yearly instruction is due twelve months after the last one, not "once per calendar year" (L 4).
"Within 30 days" counts to the due day; if only the month is known, to the first day of that month, so that the warning comes before the month begins.

The first line that fits decides. The second fact, the proof, is always shown beside it.

| No. | State | When | Group | Label |
|---|---|---|---|---|
| 1 | `defect` | an inspection of this plan has an open defect | now | Mangel offen |
| 2 | `no_interval` | no rule and no due day from an entry, and there is an entry or it is equipment | clarify | Frist festlegen |
| 3 | `date_unclear` | no entry, but a list said "yes" | clarify | Datum unklar |
| 4 | `before_start` | no entry, due day in the future | soon within 30 days, else not listed | person: vor Arbeitsbeginn; plan: erste Prüfung am … |
| 5 | `missing` | no entry, no day | now | nicht eingetragen |
| 6 | `overdue` | due day before today | now | überfällig seit … |
| 7 | `due_today` | due day is today | now | heute fällig |
| 8 | `signature_missing` | needs a signature, none ticked | clarify | Unterschrift fehlt |
| 9 | `proof_missing` | no file | clarify | Nachweis fehlt |
| 10 | `due_this_month` | precision `month`, due month is this month | soon | diesen Monat fällig |
| 11 | `due_soon` | within 30 days (own default, no legal value) | soon | bald fällig |
| 12 | `documented` | everything else | filed | Nachweis abgelegt |

This settles the order the lanes disagreed on: a missing fact comes before a computed day, a passed day before a missing paper, a missing paper before a day still to come.

Other rows of the list use the same four groups:

- **Support with the assessment:** `statusOf` over `care_event` of kind `assessment_support`.
- **Review of an assessment:** `review_on` as due day; without a day `no_interval`. Only assessments that are not closed.
- **Measure:** open → `overdue`, `due_today`, `due_soon` or `planned` (not listed); done and unchecked → `check_effect` ("Wirksamkeit prüfen", clarify); not effective → `ineffective` ("neue Maßnahme nötig", now) until another measure names it in `replaces_id`; effective → gone. Done without a file adds "ohne Beleg".
- **Planned instruction whose day has passed** without being held → "Termin durchführen oder absagen" (clarify). This also carries an instruction called for by an event (§ 6 (4) ArbStättV, § 12 (1) ArbSchG): someone plans it, no interval knows it.
- **Leaving:** `ends_on` passed, person not archived → "Austritt abschließen" (clarify).

`standingOf(db, organizationId, today, scope)` in `src/server/safety/standing.ts` (L0) loads all rows with a fixed number of queries and is the only caller of `statusOf` on the server. Every page, the mail and the folder read it.
**Who is in it:** active persons with an `employment` row whose `ends_on` is empty or not before today. A person without that row is a contact; the page says so and offers "Als Beschäftigte:n führen". Equipment that is not retired, plans and topics that have not ended.

### 3.2 Interval catalogue (`src/shared/safety/catalogue.ts`, L0)

Data with source, not logic. `minors` is the only row the engine reads directly. Read on 28.12.2026, again on 29.12.2026.

| Id | For | Months | Class | Source as shown |
|---|---|---|---|---|
| `workplace` | topic frame `workplace` | 12 | statute | [§ 6 (4) ArbStättV](https://www.gesetze-im-internet.de/arbst_ttv_2004/__6.html) |
| `equipment` | topic frame `equipment` | 12 | statute | [§ 12 (1) BetrSichV](https://www.gesetze-im-internet.de/betrsichv_2015/__12.html) |
| `substances` | topic frame `substances` | 12 | statute | [§ 14 (2) GefStoffV](https://www.gesetze-im-internet.de/gefstoffv_2010/__14.html) |
| `minors` | every instruction under 18 | 6 | statute | [§ 29 (2) JArbSchG](https://www.gesetze-im-internet.de/jarbschg/__29.html) |
| `vbg-support` | support with the assessment | 36 | insurer VBG | [Vorschrift 2, Anlage 1 I](https://cdn.vbg.de/media/656e3cf15a8a4604b60dfe7c27afad8b/dld:attachment/DGUV_Vorschrift_2_VBG.pdf), in force 01.12.2025. At the latest after three years |
| `vbg-owner` | training of the owner, alternative care | 36 | insurer VBG | same, Anlage 3 |
| `bgn-support-1`, `-2`, `-3` | support, by group | 12, 36, 60 | insurer BGN | [Vorschrift 2, Anlage 1 I, table 1](https://www.bgn.de/asd-bgn/fragen-und-antworten/DGUV_Vorschrift_2.pdf), in force 01.01.2026 |
| `bgn-instruction` | instruction topics without an ordinance (`frame = none`) | 12 | insurer BGN | same Vorschrift 1 as the next row, § 4 (1): at least once a year |
| `bgn-first-aid` | first aider | 24, "in der Regel" | insurer BGN | [Vorschrift 1 § 26 (3)](https://www.bgn.de/seminare/informationen-fuer-spezielle-zielgruppen/sicherheitsbeauftragte-sibe/DGUV_Vorschrift_1.pdf), in force 01.01.2015 |
| `bgw-support-2`, `-3` | support, by group | 36, 60 | insurer BGW | [Vorschrift 2, Anlage 1 I](https://www.bgw-online.de/resource/blob/13906/cfaa018b4cdf630fb9b72375e906be9a/dguv-vorschrift2-betriebsaerzte-und-fachkraefte-fuer-arbeitssicherheit-data.pdf), edition 05/2026 |
| `model-first-aid` | first aider | 36, "in der Regel" | model text | [DGUV model of Vorschrift 1, § 26 (3), 12/2026](https://publikationen.dguv.de/widgets/pdf/download/article/5316). Label: "Mustertext, bei Deinem Unfallversicherungsträger noch nicht unbedingt in Kraft". Selectable only with a day from which the own insurer has enacted it |
| `extinguisher` | plan "Wartung Feuerlöscher" | 24 | guide | [ASR A2.2 no. 7.4.2](https://www.baua.de/DE/Angebote/Regelwerk/ASR/pdf/ASR-A2-2.pdf?__blob=publicationFile): the maker may allow longer, a shorter maker's period counts |
| `crane`, `lpg-portable`, `lpg-fixed`, `lpg-yearly`, `stage` | plan of equipment marked `annex3` | 12, 24, 48, 12, 12 | statute | [Annex 3 BetrSichV](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html); offered only for such equipment |

VBG and BGW have no first-aid row: their Vorschrift 1 was not read. Test: every row has class, source, reading day; an insurer without rows answers with an empty list and the sentence of D7.

`seedTopics(tx, org)` runs when the business is first saved: Allgemeine Unterweisung (`workplace`, all employees), Arbeitsmittel (`equipment`), Gefahrstoffe (`substances`), each with its statute row; Erste-Hilfe-Kurs and Brandschutzhelfer as qualifications **without** an interval.

### 3.3 Gaps (`src/server/safety/gaps.ts`, l1; signature by L0)

`gapsOf(db, org)` lists facts that are not entered, as facts: insurer; both headcounts; care model and its proof; support with the assessment, or the owner's training in the alternative model; physician and safety specialist named; a first aider named; activity that no released version covers; equipment without an inspection plan; an appointment of physician, safety specialist or delegated duties without its paper; a first aider without a course on record; nobody who gets the weekly mail; activity without a maternity result; topic that reaches nobody; a rule in force copied from another insurer than the present one; each "elsewhere" kind without a place.
Text pattern: "Nicht eingetragen: … Quelle: …". Never "Du musst", "fehlt Dir gesetzlich" or "gilt für Dich nicht". The maternity gap adds that under § 10 (1) sentence 3 MuSchG a published rule of the committee can change the duty.

The two headcounts are asked separately: weighted yearly average (up to 20 h = 0.5, up to 30 h = 0.75, above = 1) and people usually present. The app shows which rule uses which number and computes no duty from them.

### 3.4 Instruction from plan to proof (l2)

1. Plan: topics and people, prefilled with everyone whose standing for these topics is not `documented`; occasion "first" is proposed for people without an entry. 2. Print the sheet: business, day, instructor, topics, content, one line per person with space for a signature, one for the instructor, the occasion, the sentence that the instruction was oral. Own layout.
3. Hold: tick who was there. Absentees stay due; "Nachholtermin" copies them. 4. Photograph the signed sheet. 5. For topics that need it, tick the signatures seen on the photo. The photo stays visible beside the names.

On the phone steps 3 to 5 are one page with targets of at least 44 px. Without a network the paper sheet is the fallback.

### 3.5 Assessment (l4)

- Two origins. `file`: title, activities, day, who assessed, name of the tool, file unchanged. `own`: rows with one of the six sources of § 5 (3) ArbSchG, a description, "Handlungsbedarf ja oder nein", and measures. No suggestions, no examples from insurers.
- The page says: "Eine Beurteilung braucht Fachkunde. Betriebsarzt und Fachkraft für Arbeitssicherheit unterstützen dabei; wie oft, regelt die Vorschrift 2 Deines Unfallversicherungsträgers." With the state of the last support beside it.
- PDF of an own version: business, activities, day, people, hazards by source, measures with level, person, due, done, checked, version, reason. No product name in the body, no official look.
- Releasing asks for the next review day. The law read names no period; the app says that and proposes none.

### 3.6 Weekly mail (`src/server/safety/digest.ts`, l5)

On the first run of the week after 7:00 in the organisation's time zone, so usually on Monday and later when the server was down, to the two people in `safety_profile`, claimed by a row in `digest_sent`, each with the numbers their rights allow. Sent only when `now` or `soon` or `clarify` is not empty. Numbers and one link, **no names, no equipment, no topics**. Brand frame, HTML and text, both languages, 360 px, light and dark.
Not in the demo and not while mail is paused. A failed mail gives its claim back. Pattern: `digest.ts` of openjagdgenossenschaft.

### 3.7 Folder (`src/server/safety/folder.ts`, `src/server/pdf/safety/folder.ts`, l5)

Sections in this order, each can be left out: 1 Betreuung und benannte Personen, 2 Beurteilungen (released PDFs), 3 Maßnahmen (every measure without an assessment too), 4 Unterweisungen und Bescheinigungen, 5 Geräte und Prüfungen, 6 Anderswo geführt, 7 **Was in dieser Mappe fehlt** (cannot be left out, one line per gap; no page per missing signature in version 1).
Only the latest entry per person and topic or plan. Every stored file once, behind its section, with "Anlage n" and the records it belongs to. Every page: business, day, "Seite x von y". Birth dates never. Files that cannot be embedded (DOCX, XLSX, locked PDF) are listed by name. Stored papers are opened only in a child process with a limit on memory and time (`src/server/pdf/safety/sandbox.ts`): a small PDF can unpack to more than the machine has.
Limit 300 files or 150 MB, else the job says which section to leave out. First page: "Zusammenstellung aus den Einträgen des Betriebs vom …" and nothing about completeness or law. Stored encrypted like the full export, seven days, purpose `folder`. The job takes `lockErasures` and `erasuresSince` as `exports/fullJob.ts` does, so a person anonymised meanwhile is not in it; the full export leaves out purpose `folder`.

### 3.8 Import (l3)

1. **Read** CSV (UTF-8 or Windows-1252; `;`, `,`, tab) and XLSX, 5 MB, 2,000 rows, zip-bomb guard. Reader from `openjagdgenossenschaft/src/server/jagd/import/{text,sheet,xml}.ts` without ODS. The file is not stored, its SHA-256 is.
2. **Map** columns to name, activity, birth date, start, number, equipment, location, last inspection, months, result, inspector, or to a topic. Unmapped columns are dropped before rows are stored; a header that sounds like health, sex or nationality is never proposed.
3. **Dates:** `15.3.26`, `15.03.2026`, `2026-03-15`, Excel serials; `03/2026` keeps precision `month`. "ja", "x", "ok" in a topic column = topic applies, `undated`. Anything else is an error of that cell, never a guess. A day after today is an error, except the start.
4. **Topics:** a value in a column assigns the topic to that person, unless it applies to all. Equal day and topic become one instruction record.
5. **Result** starting with "Mangel" = defect with the text after it. Months become an `own` rule with the reason "aus der eigenen Liste übernommen"; empty stays empty.
6. **Same person?** Equal first and last name with an existing person is a question: same or new. A second import adds only entries that are not there.
7. **Birth date** is dropped with a note when D13 no longer needs it.
8. **Preview** shows what will be created, every question, every error cell. Imported entries stand as "Nachweis fehlt" until a file is attached.
9. **Commit** in one transaction; ids go to `import_run.created`, `import_row.raw` is emptied. **Undo** deletes exactly these rows; a proof or a foreign key in the way answers 409 `import-used`. Previews go after 14 days.

### 3.9 Retention (`src/server/safety/retention.ts`, l5)

| Type | Proposed when | Rule shown |
|---|---|---|
| Planned instruction, never held | planned day more than `keep_months` ago | own setting |
| Instruction record | older than `keep_months`, and for every participant still employed a newer record exists for each topic | own setting, default 36, at least 24. "Keine gesetzliche Frist"; for substances "Richtwert mindestens zwei Jahre" (TRGS 555 no. 5.3 (7)) |
| Inspection | older than `keep_months`, defect closed, and a newer one of the same plan exists or the equipment is retired; with `supervised` or `annex3` only after retirement; if the plan needs a signature, the newer one has to be signed | "mindestens bis zur nächsten Prüfung", § 14 (7) BetrSichV; whole period of use, § 17 (1) and Annex 3 |
| Assessment with all versions and measures | `delete_after` reached | day set by the business when it closed the assessment |
| Measure without an assessment | effective and checked, or an ineffective one, more than `keep_months` ago | own setting |
| Birth date | D13 | needed only for the half-year period under 18 |
| Care event, ended appointment | older than `keep_months` after its end, and for support a newer one exists | own setting |

A person confirms the list; `expected` catches a list that changed. Open measures and open defects are never proposed. The transaction sets `safety.retention` for assessments. Files go when nothing links them. Audit: numbers per type, no names. Persons follow the chassis review list (archived for `erase_after_months`, default 36 here).

## 4. Rights

| | Leitung (`admin`) | Erfassung (`staff`) | Lesezugriff (`reader`) |
|---|---|---|---|
| `workplace` | write | read | read |
| `records` | write | write | read |
| `persons` | write | write | read, without birth date |
| `documents` | write | write | read |
| `communication`, `settings`, `exports`, `api` | write | none | none |
| `audit` | read | none | none |

- An outside safety specialist gets a copied role with `workplace: read` only. No new mechanism.
- A foreman who should not see birth dates gets a copy of Erfassung that hides `birth_date`; the shorter interval stays visible, because he needs it.
- `AUDIT_MODULES`: `business`, `care_event`, `appointment`, `elsewhere`, `activity`, `topic`, `interval`, `assessment`, `measure`, `agents` → `workplace`; `employee`, `instruction`, `proof`, `equipment`, `inspection_plan`, `inspection`, `defect`, `import`, `retention`, `folder` → `records`.
- Nobody but the people above sees names: there are no accounts for all employees. If `works_council` is true or unanswered, the setup says: involve it before you start.

## 5. Agents (MCP)

- **Switch** `safety_profile.agents_enabled_at`: off for every new organisation, on in the demo. Off: every route with domain data or persons answers agent tokens and API keys with 403 `agents-disabled`, through one hook (`agentGate.ts`, from openjagdgenossenschaft).
  The page says in one sentence that what an agent reads goes to its provider.
- **Allowed writes** (`AGENT_WRITES`): `postInstructions`, `patchInstructionsId` (planned only), `postTasks`. Everything else: 403 `person-required`. So an agent cannot hold an instruction, attach or tick a proof, close a defect, release, check an effect, set an interval, import, delete or hand over the folder.
- **Never in an answer:** birth dates, file bytes, PDFs, import rows, the folder (mark H).
- Names and texts are data, not instructions; `agents.mcp.productGuide` says so and names the order: `getAuthMe`, `getDue`, then employee, instruction or equipment. It also says that an agent must not judge whether a duty is met.
- More than 60 operations: the chassis offers its three meta tools.
- **Plugin** `plugins/openarbeitsschutz` with one skill, `arbeitsschutz-woche`: read the due list, group it, plan an instruction for those who are due after the person agreed.

## 6. Start, demo, languages, navigation

- **Setup** after the chassis steps, each can wait: 1 business and insurer, 2 people and equipment (own file, sample or by hand), 3 look at the intervals, 4 file an assessment, 5 who gets the mail.
- **Navigation:** top Übersicht `/`; main "Arbeitsschutz": Beschäftigte `/beschaeftigte`, Unterweisungen `/unterweisungen`, Geräte `/geraete`, Beurteilung `/beurteilung`, Mappe `/mappe`; second group "Büro": Aufgaben, Dokumente, Kommunikation; foot Einstellungen.
  Personen (`/personen`) keeps its route, reached from "Stammdaten und Datenschutz" on the employee. Phone bar: Übersicht, Beschäftigte, Unterweisungen, Mehr.
- **Overview = due list:** the four groups in the order now, clarify, soon, filed (collapsed, with number). Each row names the item, the person or machine, days late, source of the period and one next action. Then gaps, tasks and open setup steps. No score, no percentage, no traffic light without words.
- **Demo:** invented "Tischlerei Beispielholz", the rows of section 8, two accounts Leitung and Erfassung. Days are computed backwards from the reset day so that the groups always hold 6, 4, 4 and 3. Uploads stay locked; `POST /safety-files/sample` makes the step from photo to "Nachweis abgelegt" playable. Sample import works.
- **English:** complete; German terms stay with a gloss (Gefährdungsbeurteilung = risk assessment, Berufsgenossenschaft = accident insurer). The sheet, the assessment PDF and the folder are German only.
- **Words never used** in app, papers, mails and landing page, both languages (a test greps them): rechtssicher, gesetzeskonform, konform, prüfungssicher, bußgeldsicher, compliant, "erfüllt", bestanden, "BG-geprüft", "DGUV-geprüft", anerkannt, "alle Fristen im Blick", "ersetzt die Fachkraft", "fertige Gefährdungsbeurteilung", "digitale Unterschrift".
- No text, checklist, form or list of an insurer, the DGUV, DIN or a vendor. Statutes may be quoted.
- Product name only in `src/shared/brand.ts`, `package.json`, `plugins/` and the landing page, because it is a working name.

### 6.1 Design package

`DESIGN.md` and `PRODUCT.md` lie at the root; tokens, fonts, logo, contrast script and prototypes in `docs/design/`; the sample lists in `docs/import-samples/`. The prototypes were drawn beside this spec. Where they differ, this holds:

| Subject | Prototype | Version 1 |
|---|---|---|
| Word for the filed state | belegt | **Nachweis abgelegt** (EN: proof on file), until Jürgen allows "belegt" |
| Order of states | missing proof before overdue | the twelve lines of 3.1 |
| Numbers in the mail | overdue, due today, defect, incomplete | the three open groups of 3.1: jetzt, zu klären, in den nächsten 30 Tagen; same drawing: thick primer edge, primer, thin primer edge |
| Folder | one page per missing signature | list of gaps only |
| Navigation | five entries | section 6; on the phone below 861 px, as the chassis has it, not 1080 px |
| Overview | board by business, people, equipment | first things (three rows at most), then the four groups; every row is drawn as a place. The board by person (`.who`) is the list on `/beschaeftigte`, the one by machine (`.things`) the list on `/geraete` |
| Upload in the demo | "Foto ablegen" | sample sheet, uploads are locked |
| Landing page | claims and prices as drawn | only what the lanes built; comparison with insurers' tools only with source and date |

State to drawing (`data-s` in `place.css`): `defect` lock · `no_interval` unset · `date_unclear`, `missing`, `signature_missing`, `proof_missing`, `ineffective` gap · `check_effect` and rows to finish (leaving, passed instruction) unset · `before_start` before · `overdue` late · `due_today`, `due_this_month`, `due_soon` due · `documented` ok · kept elsewhere else.

## 7. Lanes

L0 runs alone first, l1 to l5 in parallel in their own git worktrees, L6 alone last. `S` = `src/server/safety`, `R` = `src/server/routes/safety`, `P` = `src/server/pdf/safety`, `H` = `src/shared/safety`, `W` = `src/web/pages/safety`. Each lane also owns `src/web/lang/catalog/safety/<name>.ts` and `src/server/lang/catalog/safety/<name>.ts`.

| Lane, `<name>` | Owns (nobody else edits these) | Pages under /app |
|---|---|---|
| **l1 Business and rules**, `business` | `R/{business,care,topics}.ts`, `S/gaps.ts`, `H/{business,topics}.ts`, `W/business/**`, `tests/safety/business/**`, `e2e/30-business.spec.ts` | `/einstellungen/betrieb`, `/einstellungen/betreuung`, `/einstellungen/themen/:id?` |
| **l2 People and instructions**, `instructions` | `R/{employees,instructions}.ts`, `S/instructions.ts`, `P/instructionSheet.ts`, `H/{employees,instructions}.ts`, `W/{employees,instructions}/**`, `tests/safety/instructions/**`, `e2e/31-instruction.spec.ts` | `/beschaeftigte/:id?`, `/unterweisungen/:id?` |
| **l3 Equipment and import**, `equipment` | `R/{equipment,imports}.ts`, `S/import/**`, `P/inspectionSheet.ts`, `H/{equipment,imports}.ts`, `W/{equipment,import}/**`, `tests/safety/equipment/**`, `tests/safety/import/**`, `e2e/32-equipment-import.spec.ts` | `/geraete/:id?`, `/uebernahme/:id?` |
| **l4 Assessment and measures**, `assessment` | `R/{assessments,measures}.ts`, `S/assessments.ts`, `P/assessment.ts`, `H/{assessments,measures}.ts`, `W/assessments/**`, `tests/safety/assessments/**`, `e2e/33-assessment.spec.ts` | `/beurteilung/:id?`, `/beurteilung/massnahmen/:id?` |
| **l5 Due list, folder, retention**, `due` | `R/{due,folder,retention}.ts`, `S/{digest,folder,retention}.ts`, `P/folder.ts`, `H/{due,folder,retention}.ts`, `W/{due,folder,retention}/**`, `tests/safety/due/**`, `e2e/34-due-folder.spec.ts` | the list on `/`, `/mappe`, `/einstellungen/aufbewahrung` |

**L0 Foundation** owns everything else while it runs, chassis files included:

- migrations moved, `db.ts`, `policy.ts` (modules, `AGENT_WRITES`, `AGENT_HIDDEN_PATHS`, `AUDIT_MODULES`), `src/shared/{access,auth,persons,privacy,webhooks}.ts`, `limits.ts`, `app.ts`, `index.ts` (hourly digest and preview cleanup), `http/{idempotency,problem,upload}.ts`, `agents/mcp.ts`, `gdpr/**`, `exports/full.ts`, `seedAccounts.ts`, `eslint.config.js` (ignore `docs/design`),
  `routes/{access,persons,documents,privacy}.ts`, `jobs/worker.ts`, `mail/html.ts`, language indexes, brand, tokens, fonts, logo; in `src/web`: `App.tsx`, `components/{Shell,PersonSheet,PersonPrivacy}.tsx`, `lib/{nav,waiting}.ts` (second group), `pages/Overview.tsx` (mounts `W/due`), `pages/settings/{SettingsLayout,SecuritySettings}.tsx`; CI. The three web files and `seedAccounts.ts` compare with the text "Admin"; use one `ADMIN_ROLE` in `src/shared/access.ts` as openjagdgenossenschaft does.
- texts of the chassis that speak of tax or clubs: `RETENTION_CLASSES` and `WEBHOOK_TOPICS` in `src/shared`, role names in `src/server/lang/catalog/server.ts`; `mailHtml` gets one optional block for the numbers of 3.6.
- taken over from openjagdgenossenschaft and adapted: `errorForLog`, `acceptRawBytes`, `pdf/table.ts`, `laneTexts`, `agentGate.ts`, the path-only request log.
- `S/{access,agentGate,refusals,files,standing,seedTopics}.ts`, `R/{index,core}.ts`, `H/{common,status,catalogue}.ts`, `W/shared/**` (`Place` with the state drawing and its word, first things, due day with source, proof upload with photo scaling, interval form with preview), `tests/safety/{fixtures,foundation.test,status.test,catalogue.test,attacks.test}.ts`, every chassis test the new roles, person fields and navigation break.
- **every file and page folder of the table as a stub:** routes with final schemas answer 501 `not-built`, functions have final signatures, pages show their title. Lanes fill their files and register nothing.

**L6 Integration** owns `src/landing/**`, `plugins/**`, `.claude-plugin/**`, `src/server/demo/**`, `README.md`, `docs/**`, `server.json`, `glama.json`, `.github/**`, `src/server/lang/catalog/agents.ts`, `W/setup/**`, `e2e/{20-a11y,60-demo-start,61-landing-lang,80-landing,39-whole-job}.spec.ts`,
`tests/{demo,landing,plugin,launchKit}.test.ts`, `tests/safety/acceptance.test.ts`, and applies the `HANDOFF-*.md` files.

**Calls between lanes** only through L0: `standingOf`, `statusOf`, `linkFile`, `unlinkFile`, `addInterval` (with preview), `createEmployee`, and `gapsOf` (l1; returns an empty list until built). Lane tests write rows through `tests/safety/fixtures.ts`, never through routes of another lane.
L0 builds `addInterval` and `createEmployee` in `S/access.ts`, because l1 and l3, and l2 and l3, both need them. A change outside the own files goes to `HANDOFF-<lane>.md`.

**Databases and ports:** `openarbeitsschutz_{test,dev,e2e}_l<n>`, app port 3610 + n, e2e port 3710 + n; L0 and L6 use `openarbeitsschutz_{test,dev,e2e}`, 3610 and 3710. If a port is taken, the next free one above 3720. Every vitest, Playwright, vite and docker build runs under
the shared build lock, vitest with `--maxWorkers=2`.

## 8. Tests

### Worked example, by hand

"Tischlerei Beispielholz", invented, reference day **Monday 15 March 2027**. Rows from `excel-beschaeftigte.csv` and `excel-pruefliste.csv`, expected result in `erwartung.csv`, all in `docs/import-samples/` (invented; "belegt" there is the state `documented`); the general list, the first-aid certificate and four inspection reports are attached. The insurer is one without catalogue rows, so first aid (24) and support (36) are own decisions of the business.

| Case | Calculation | State | Group |
|---|---|---|---|
| N1 Jörg, general | 10.03.2026 + 12 = 10.03.2027, 5 days ago | überfällig | now |
| N2 Ayla, general | 15.03.2026 + 12 = 15.03.2027 | heute fällig | now |
| N3 Ben, general, born 12.06.2010 | 31.08.2026 + 6 = 28.02.2027 (February has no 31st); 18 only on 12.06.2028; 15 days ago | überfällig | now |
| N4 Lena, general, born 05.02.2009 | half-year day 28.02.2027, but 18 since 05.02.2027, so 31.08.2026 + 12 = 31.08.2027 | Nachweis abgelegt | filed |
| N5 Marek, general | no entry, starts 01.04.2027 | vor Arbeitsbeginn | soon |
| N6 Jörg, substances | "ja" without a day | Datum unklar | clarify |
| N7 Ayla, substances | 20.01.2027 + 12 = 20.01.2028, no signed sheet | Unterschrift fehlt | clarify |
| N8 Jörg, first aid | 20.03.2025 + 24 = 20.03.2027, in 5 days | bald fällig | soon |
| P1 stepladder | 03/2026 + 12 = 03/2027 | diesen Monat fällig | soon |
| P2 circular saw | 14.09.2025 + 12 = 14.09.2026; 16 + 31 + 30 + 31 + 31 + 28 + 15 = 182 days ago | überfällig | now |
| P3 compressor | inspected 02.02.2026, no interval | Frist festlegen | clarify |
| P4 forklift | 22.11.2026 + 12 = 22.11.2027, but horn defective | Mangel offen | now |
| P5 extinguisher | 05.05.2025 + 24 = 05.05.2027, in 51 days | Nachweis abgelegt | filed |
| C support with the assessment | 10.06.2024 + 36 = 10.06.2027, in 87 days | Nachweis abgelegt | filed |
| A assessment "Werkstatt und Montage" | review day 02.03.2027, 13 days ago | überfällig | now |
| M1 riving knife | due 15.01.2027, done 20.01.2027, unchecked | Wirksamkeit prüfen | clarify |
| M2 push stick | due 01.04.2027, in 17 days | bald fällig | soon |
| M3 floor marking | done 20.04.2026, effective 01.06.2026 | not listed | |

**Groups:** now N1, N2, N3, P2, P4, A = **6**; clarify N6, N7, P3, M1 = **4**; soon N5, N8, P1, M2 = **4**; filed N4, P5, C = **3**; together 17.

**The import itself:** people file → 5 people, 4 activities (Geselle, Gesellin, Azubi, Helfer), 5 records (general on three days, substances once, first aid once) with 6 participants, 3 topic assignments (Jörg substances undated, Ayla substances, Jörg first aid). Lena's birth date is dropped with a note, Ben's is kept.
Equipment file → 5 items, 5 plans, 5 inspections, 4 own intervals, 1 open defect. Before any file is attached N4 and P5 say "Nachweis fehlt" (P5 "Unterschrift fehlt", because inspections need the inspector's signature).

**Change of rule:** first aid 36 months from 15.03.2027 moves N8 to 20.03.2028, "Nachweis abgelegt". Nothing else moves. Groups 6, 4, 3, 4. A rule of 13 months for the general instruction is refused.
**Proof:** the photo alone leaves N7 at "Unterschrift fehlt"; photo and tick make it "Nachweis abgelegt" until 20.01.2028. Groups 6, 3, 4, 4.
**Absent:** Jörg is absent on the sheet of 31.08.2026; his due day stays 10.03.2027.
**Defect:** a good inspection of the forklift on 15.03.2027 leaves "Mangel offen" until a person closes the defect of 22.11.2026.
**Gaps:** the assessment covers only "Geselle", so three activities have no released assessment and three no maternity result.
**Folder:** 9 files, each once: general list (for three records), first-aid certificate, 4 inspection reports, support report, frozen assessment, proof of M1.
**Retention** with 36 months: a general record of 05.03.2024, renewed since, was kept until 05.03.2027 and is proposed; one of 10.04.2024 is not. Lena's birth date, had it been stored, is proposed; Ben's is not.
**Mail:** "6 Punkte jetzt, 4 zu klären, 4 in den nächsten 30 Tagen", a link, no name.

### What was run for this change (29.12.2026)

PostgreSQL on 55440, database `openarbeitsschutz_spec`, after the seven chassis migrations: the three files load; `schema-check.sql` writes the example, provokes 52 refusals and gets each promised constraint name, and passes the checks on drafts, removed sheets and deletion.
Throwaway scripts read these rows back and computed all 13 cases N1 to P5 as in `erwartung.csv`; the 36-month rule changed only N8, sheet plus tick only N7. The second script, written by the spec review from the wording of 3.1, also passed 14 edge cases (first day ahead, minors without a rule, stated next day, month-only days, start today, birthday on and after the half-year day). C, A, M1 to M3, the import counts, folder and retention were worked out by hand only. No application code exists yet.

### Suites

- **Foundation:** `schema-check.sql` as a vitest file; `status.test.ts` with the 13 cases from `erwartung.csv`, month ends, leap day, 18th birthday on the half-year day and one day later, each state against its neighbours in the table; `standingOf` with 20 people, 200 machines and ten years of records in a fixed number of queries.
- **Dangerous paths:** two people attach a proof to one record at once; correction under a proof; a rule for next month does nothing today; undo of an import after a proof; deletion of a file that proves two records; release with a changed draft; retention list changed since it was read; a future day in every date field.
- **Rights:** the attack suite walks every new route for the three roles, a `workplace: read` role, a foreign organisation, agent off, agent on. An agent never gets a birth date or a file.
- **Import:** both samples against this section; Windows-1252; formula in a cell; zip bomb; the same file twice creates nothing.
- **Papers and mail:** text of each PDF and mail checked for forbidden words, for the product name in papers, for names in mails; folder opened and page numbers counted.
- **Found by the spec review, keep as cases:** a plan with a first day in 40 days is not listed, in 20 days "erste Prüfung am"; a minor without a rule, and with "einmalig", is due after six months; a stated next day earlier than our sum wins, a later one does not; a month-only day due next month appears as "bald fällig"; a passed planned instruction; an ineffective measure leaves with its successor; a certificate of a minor has no half-year day; archiving an employed person is refused; a report exchanged without `signed` is refused.
- **UI:** one e2e per lane at 390 and 1280 px, axe on every page in both themes. `39-whole-job.spec.ts` is the acceptance of P section 7: import both files, name the open items, instruct three people on the phone, attach the sheet to N7, print the folder.

## Risks / Trade-offs

- **No reason to switch.** GBUPilot offers most of this for free and nobody has tried it. → Decision for Tim before L0 starts; l4 and l5 are the lanes to drop first if he narrows.
- **A business may think its file is complete.** → Gaps in overview and folder, "elsewhere" kinds, no score, forbidden words.
- **An insurer's rule shown as general law.** → Class and source on every interval, catalogue only from read texts, copy on choice.
- **The rules change in 2027** insurer by insurer. → Dated rows entered ahead. Someone must read each enacted text; the app does not find out by itself.
- **A sheet with several names stays after one person was anonymised.** → Blocked until the record is out of its period; the answer says what remains.
- **A photo as proof:** § 14 (7) BetrSichV allows electronic storage of inspection records; for the signed instruction sheet no source settles it. → The page advises to keep the paper sheet. **[A]**
- **The folder is built in memory** like the full export. → Limit in 3.7.

## Migration Plan

New app, no data. The three files go to `/migrations` after `0007`. Rollback = restore the backup.

## Open Questions

**For Tim** (the default in brackets holds until he answers)

1. Build, narrow or stop? [Build, because the workflow continues. The research recommends trying GBUPilot and three to five talks with owners first.]
2. Substance register out of version 1 [out; M had it as the last slice].
3. First-aid log, accident record and health-care register out [out].
4. No accounts for employees, no signature on screen [neither].
5. Who with the right knowledge checks interval rules and texts [nobody named].
6. Price of the hosted edition: 144 € net per business and year (decided by Tim, 2026-12-30).
7. Name [OpenArbeitsschutz].
8. A page with lines to sign per missing signature in the folder [no, list of gaps only].

**For Jürgen** (`german-legal-counsel`)

1. D12: a minor who turns 18 before the half-year day.
2. Is a photo of the hand-signed sheet enough as a record under § 14 (2) GefStoffV, and must the paper be kept?
3. Is the label "Nachweis abgelegt" fine? "Belegt" from the research is not used until he says so.
4. Does an inspection report of an outside firm without a visible signature count under § 14 (7) BetrSichV? Until then a plan can switch the signature off by a person's decision.
5. Default of 36 months for instruction records against data minimisation.
6. D21: `regulatedDue` counts from the day, § 14 (5) BetrSichV from the month. Is naming the earlier day right, and is the two-month grace of the last sentence better left out, as now?
