Lanes follow design.md section 7. L0 runs alone and leaves the suite green; l1 to l5 run in parallel, each in its own git worktree with its own database and port, and edit only the files their lane owns; L6 runs alone last.
Before hand-off every lane runs `npm run typecheck`, `npm run lint`, its vitest folder with `--maxWorkers=2` and its own e2e spec, one after another, each under the shared build lock.
A change needed outside the lane's files goes into `HANDOFF-<lane>.md` for L6. Appearance comes from `DESIGN.md`. Small commits, no push. Texts are our own; nothing from insurers or vendors.

**Before 1.1:** Tim's answer to "build, narrow or stop" (design, Open Questions 1), or the default there.

## 1. L0 Foundation (alone, first)

- [x] 1.1 Databases `openarbeitsschutz_{test,dev,e2e}` in `tests/`, `e2e/`, `playwright.config.ts` and CI; package name, `src/shared/brand.ts`, plugin folder; tokens, font, logo, favicon and theme colours from `docs/design/` as `DESIGN.md` says
- [x] 1.2 `git mv` the three files from `migrations/` of this change to `/migrations`; Kysely types; `foundation.test.ts` runs every case of `schema-check.sql`; two connections attach a proof at once; the demo reset and the deletion of an organisation remove released assessments and interval rules
- [x] 1.3 `policy.ts`: two modules, three renamed roles, `ADMIN_ROLE` instead of the text "Admin" (web: `SettingsLayout`, `PersonPrivacy`, `SecuritySettings`; `seedAccounts.ts`; tests), `AGENT_WRITES`, `AGENT_HIDDEN_PATHS`, `AUDIT_MODULES`; labels in both languages; chassis tests adjusted
- [x] 1.4 `H/status.ts` with the 13 cases of `erwartung.csv` copied into the test, month ends, leap day, 18th birthday on and after the half-year day, the cases of design 8 "Found by the spec review", every state against its neighbours; `H/catalogue.ts` with the rows of design 3.2, test: no row without class, source and reading day
- [x] 1.5 `errorForLog`, `acceptRawBytes`, `pdf/table.ts`, `laneTexts`, `agentGate.ts` and the path-only request log taken over from openjagdgenossenschaft and adapted
- [x] 1.6 `refusals.ts` (asked first by `errorHandler`, both languages), `files.ts` (`linkFile`, `unlinkFile`, magic bytes, refusal of a GPS block), `standing.ts` with a fixed number of queries, `access.ts` (`addInterval` with preview, `createEmployee`), `seedTopics.ts`; `core.ts`
- [x] 1.7 Every file and folder of the lane table as a stub with final schemas (501 `not-built`), registered; `eslint.config.js` ignores `docs/design`; raw upload rule, `DEMO_LOCKED`, `IDEMPOTENT_ROUTES`, `Countable`; test: operation ids equal the tables of design 2
- [x] 1.8 Persons: note gone from input, output and page, `birth-date-adult`, person files gone from API and page, hint at custom fields, `still-employed` when archiving; GDPR: Art. 15 tables, blockers with day, anonymise with the list of what remains; sweep of `folder` files with the full exports, and the full export without them; texts of `RETENTION_CLASSES` and `WEBHOOK_TOPICS`
- [x] 1.9 Shell: navigation with second group, phone bar, overview frame, settings tabs; `W/shared` (`Place`, first things, due day with source, proof upload with photo scaling, interval form with preview) usable by keyboard and screen reader
- [x] 1.10 `fixtures.ts` (the rows of design 8, users per role, agent token); attack suite green for all stubs; owned paths checked for overlap by script; hourly hook for mail and preview cleanup; full vitest and e2e suite, `openspec validate --all --strict`

## 2. l1 Business and rules

- [x] 2.1 Business: insurer, two headcounts, works council, care model with proof, recipients, `keepMonths`, agent switch; hint above 20 without naming a duty
- [x] 2.2 Care events, appointments (area and powers for delegated duties), "kept elsewhere"
- [x] 2.3 Activities with topics and maternity result; topics with ordinance, signature and reach
- [x] 2.4 Intervals: catalogue with the own insurer first, own decision with reason, rule for a later day, preview of changed due days; test: first aid 36 months moves only N8, 13 months refused, a rule for next month does nothing today
- [x] 2.5 `gapsOf` with source per line; test: no sentence of design 3.3 that is forbidden; insurer without rows shows the sentence of D7
- [x] 2.6 e2e `30-business` at 390 and 1280 px

## 3. l2 People and instructions

- [x] 3.1 List and sheet of an employee with standing per topic; create, activities, own topics, owner, leaving now and later
- [x] 3.2 Plan an instruction with occasion and the people proposed for it; agents only while planned
- [x] 3.3 Sheet to sign as PDF, own layout
- [x] 3.4 Hold with attendance, "Nachholtermin", proof with signature ticks beside the photo, one list for several days, taking a proof off; test: N7 before and after, Jörg absent on 31.08.2026
- [x] 3.5 Certificates by the same path
- [x] 3.6 e2e `31-instruction`: three people on a 390 px phone from planning to "Nachweis abgelegt"

## 4. l3 Equipment and import

- [x] 4.1 Equipment, plans, intervals, retiring
- [x] 4.2 Inspections with report and signature tick, defect opened and closed; test: P1 to P5, a good inspection leaves the old defect open; next day stated on the report
- [x] 4.3 Own inspection sheet as PDF
- [x] 4.4 Readers for CSV and XLSX with limits; tests: Windows-1252, formula, zip bomb
- [x] 4.5 Mapping, dates, questions, preview, commit with `expected`, undo; both samples give the counts of design 8; the same file twice creates nothing; unmapped columns are nowhere in the database
- [x] 4.6 e2e `32-equipment-import` with both samples and an undo

## 5. l4 Assessment and measures

- [x] 5.1 Assessment by file from another tool or own form, activities, review day
- [x] 5.2 Hazards by the six sources; new version with reason and kept keys, measures not doubled
- [x] 5.3 Release with step-up, `hazard-without-measure`, frozen PDF and checksum; closing with `deleteAfter`
- [x] 5.4 Measures: person and day, done, effect, ineffective leads to a new measure that names it, reopen
- [x] 5.5 PDF of an own version; notice about professional knowledge; e2e `33-assessment`

## 6. l5 Due list, folder, retention

- [x] 6.1 `GET /due` and the list on the overview: four groups, days, source, one action per row, gaps; numbers 6, 4, 4, 3 of design 8; a role without `records` sees no names from it
- [x] 6.2 Weekly mail: once per week and person, no names, both languages, brand frame, claim given back after a failure
- [x] 6.3 Folder: preview, job, sections, attachments once, gaps, page numbers, limit; test: the 9 files of design 8, no birth date, no forbidden word
- [x] 6.4 Retention: proposals with rule and source, confirmation with `expected`, files without links gone; both edge days of design 8; supervised equipment kept
- [x] 6.5 e2e `34-due-folder`

## 7. L6 Integration (alone, last)

- [x] 7.1 Merge the lanes, apply `HANDOFF-*.md`, no `not-built` left in `src/server`
- [x] 7.2 Setup steps; demo business with days computed from the reset day (6, 4, 4, 3), two accounts, sample sheet, sample import, reset
- [x] 7.3 Landing page in both languages, both themes, with the free insurer tools named as a sensible choice, limits stated, price only with `HOSTED_SIGNUP_URL`; test greps forbidden words in app, papers, mails and landing page
- [x] 7.4 `agents.mcp.productGuide`, plugin with skill `arbeitsschutz-woche`, README, `docs/` (sample record of processing, sample information for employees, limits, sources of the catalogue)
- [x] 7.5 `acceptance.test.ts` and `39-whole-job.spec.ts`: the job of `product.md` section 7 from import to folder; measure `standingOf` and the folder and write the times down. Measured 2026-12-29 on the development laptop: `standingOf` 5.8 ms (mean of 20, demo business, 5 people and 5 devices; a larger business only has its number of queries tested, not its time); folder job 1.6 s for 20 pages with 9 attachments, 1.8 to 3.4 s from the click in the browser
- [x] 7.6 Axe on every page in both themes at 390 and 1280 px; full vitest and e2e suite; `openspec validate --all --strict`; `npm audit`
- [x] 7.7 Security review of the hosted edition: only the newest folder stays, birth dates leave the log and are proposed only to who may change them (`tests/safety/due/`)
