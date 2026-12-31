import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import { IDEMPOTENT_ROUTES } from '../../src/server/http/idempotency.ts';
import { AGENT_HIDDEN_PATHS, AGENT_WRITES } from '../../src/server/policy.ts';
import { names } from '../agents/helpers.ts';
import { enrollTotp, testApp, userWithRole } from '../helpers.ts';
import { addExample, addFile, agentTokens, EXAMPLE_PEOPLE, safetyOrg, setAgents, type SafetyOrg } from './fixtures.ts';

/**
 * Attack suite of the product's routes: every route of the OpenAPI document with a valid request, as another organisation,
 * as each role, without a fresh confirmation, and as an agent with the switch off and on. RIGHTS is the table of
 * design.md §2 (`+` = both rights, `|` = one of them; then S = fresh confirmation, H = a read hidden from agents, A = an agent
 * may write, I = idempotency key, R = raw bytes). A new route needs a line there, and one in `bodies` if it takes a body.
 */
config.rateLimitPerMinute = 1_000_000;
config.filesDir = await mkdtemp(join(tmpdir(), 'oas-attack-'));
const ctx = await testApp();
afterAll(() => ctx.close());

const RIGHTS: Record<string, string> = {
  postSafetyFiles: 'workplace:write R',
  postSafetyFilesSample: 'workplace:write I',
  getSafetyFilesId: 'workplace:read H',
  getBusiness: 'workplace:read',
  patchBusiness: 'workplace:write',
  putBusinessAgents: 'settings:write S',
  getGaps: 'workplace:read',
  postBusinessCareIntervals: 'workplace:write I',
  getCareEvents: 'workplace:read',
  postCareEvents: 'workplace:write I',
  patchCareEventsId: 'workplace:write',
  deleteCareEventsId: 'workplace:write',
  getAppointments: 'workplace:read',
  postAppointments: 'workplace:write I',
  patchAppointmentsId: 'workplace:write',
  getElsewhere: 'workplace:read',
  putElsewhereKind: 'workplace:write',
  getActivities: 'workplace:read',
  postActivities: 'workplace:write I',
  patchActivitiesId: 'workplace:write',
  getTopics: 'workplace:read',
  postTopics: 'workplace:write I',
  patchTopicsId: 'workplace:write',
  getIntervalCatalogue: 'workplace:read',
  postTopicsIdIntervals: 'workplace:write I',
  getEmployees: 'records:read',
  postEmployees: 'persons:write I',
  getEmployeesId: 'records:read',
  patchEmployeesId: 'persons:write',
  putEmployeesIdActivities: 'records:write',
  putEmployeesIdTopics: 'records:write',
  postEmployeesIdLeave: 'persons:write',
  getInstructions: 'records:read',
  postInstructions: 'records:write AI',
  getInstructionsId: 'records:read',
  patchInstructionsId: 'records:write A',
  deleteInstructionsId: 'records:write',
  postInstructionsIdHold: 'records:write',
  getInstructionsIdSheetPdf: 'records:read H',
  putInstructionsIdProof: 'records:write',
  deleteInstructionsIdProof: 'records:write S',
  postInstructionsProofs: 'records:write I',
  postQualifications: 'records:write I',
  getEquipment: 'records:read',
  postEquipment: 'records:write I',
  getEquipmentInspectionSheetPdf: 'records:read H',
  getEquipmentId: 'records:read',
  patchEquipmentId: 'records:write',
  postEquipmentIdRetire: 'records:write',
  postEquipmentIdPlans: 'records:write I',
  patchInspectionPlansId: 'records:write',
  postInspectionPlansIdIntervals: 'records:write I',
  postInspectionPlansIdInspections: 'records:write I',
  patchInspectionsId: 'records:write',
  putInspectionsIdProof: 'records:write',
  deleteInspectionsIdProof: 'records:write S',
  postInspectionsIdCloseDefect: 'records:write',
  getImports: 'records:write+persons:write H',
  postImports: 'records:write+persons:write R',
  postImportsSample: 'records:write+persons:write I',
  getImportsId: 'records:write+persons:write H',
  deleteImportsId: 'records:write+persons:write',
  getImportsIdRows: 'records:write+persons:write H',
  putImportsIdMapping: 'records:write+persons:write',
  patchImportsIdRowsRowNo: 'records:write+persons:write',
  postImportsIdCommit: 'records:write+persons:write',
  postImportsIdUndo: 'records:write+persons:write S',
  getAssessments: 'workplace:read',
  postAssessments: 'workplace:write I',
  getAssessmentsId: 'workplace:read',
  patchAssessmentsId: 'workplace:write',
  postAssessmentsIdVersions: 'workplace:write I',
  postAssessmentsIdClose: 'workplace:write S',
  patchAssessmentVersionsId: 'workplace:write',
  deleteAssessmentVersionsId: 'workplace:write',
  putAssessmentVersionsIdHazards: 'workplace:write',
  postAssessmentVersionsIdRelease: 'workplace:write S',
  getAssessmentVersionsIdDocumentPdf: 'workplace:read H',
  getMeasures: 'workplace:read',
  postMeasures: 'workplace:write I',
  patchMeasuresId: 'workplace:write',
  deleteMeasuresId: 'workplace:write',
  postMeasuresIdDone: 'workplace:write',
  postMeasuresIdCheck: 'workplace:write',
  postMeasuresIdReopen: 'workplace:write',
  getDue: 'workplace:read|records:read',
  getFolderPreview: 'workplace:read+records:read H',
  postFolder: 'workplace:read+records:read S',
  getFolderId: 'workplace:read+records:read SH',
  getRetention: 'workplace:write+records:write H',
  postRetentionDelete: 'workplace:write+records:write S',
};
const right = (op: string) => { const [need, marks = ''] = RIGHTS[op]!.split(' '); return { need: need!, marks }; };
const FIRST = 'safety-files|business|gaps|care-events|appointments|elsewhere|activities|topics|interval-catalogue|employees|instructions|qualifications|equipment|inspection-plans|inspections|imports|assessments|assessment-versions|measures|due|folder|retention';

const NOBODY = '00000000-0000-4000-8000-000000000001';
/** In the past whenever the suite runs. */
const DAY = '2026-06-01';
const HASH = 'a'.repeat(64);
/** Real ids by first path segment: `/topics/{id}` gets a topic. Also used in bodies, by the same names. */
let ids: Record<string, string>;
/** A valid body per operation; operations without a line get `{}`. */
const bodies = (): Record<string, unknown> => {
  const interval = { validFrom: '2099-01-01', months: 12, basis: 'own', reason: 'Angriff' };
  const removal = { reason: 'Angriff' };
  return {
    patchBusiness: { insurerName: 'Angriff' },
    putBusinessAgents: { enabled: true, understood: true },
    postBusinessCareIntervals: interval,
    postCareEvents: { kind: 'visit', heldOn: DAY, providedBy: 'Angriff' },
    patchCareEventsId: { providedBy: 'Angriff' },
    postAppointments: { kind: 'physician', externalName: 'Angriff', startsOn: DAY, form: 'none' },
    patchAppointmentsId: { externalName: 'Angriff' },
    putElsewhereKind: { place: 'Angriff' },
    postActivities: { name: 'Angriff' },
    patchActivitiesId: { name: 'Angriff' },
    postTopics: { kind: 'instruction', name: 'Angriff' },
    patchTopicsId: { name: 'Angriff' },
    postTopicsIdIntervals: interval,
    postEmployees: { lastName: 'Angriff' },
    patchEmployeesId: { startsOn: DAY },
    putEmployeesIdActivities: { activityIds: [] },
    putEmployeesIdTopics: { topicIds: [] },
    postEmployeesIdLeave: { endsOn: DAY },
    postInstructions: { plannedFor: '2099-01-01', topicIds: [ids.topics] },
    patchInstructionsId: { content: 'Angriff' },
    postInstructionsIdHold: { heldOn: DAY, occasion: 'repeat', conductedBy: 'Angriff', oral: true, presentIds: [ids.employees] },
    putInstructionsIdProof: { fileId: ids.recordsFile },
    deleteInstructionsIdProof: removal,
    postInstructionsProofs: { fileId: ids.recordsFile, instructionIds: [ids.instructions] },
    postQualifications: { personId: ids.employees, topicId: ids.qualification, completedOn: DAY, provider: 'Angriff' },
    postEquipment: { name: 'Angriff' },
    patchEquipmentId: { name: 'Angriff' },
    postEquipmentIdRetire: { retiredOn: DAY },
    postEquipmentIdPlans: { name: 'Angriff' },
    patchInspectionPlansId: { name: 'Angriff' },
    postInspectionPlansIdIntervals: interval,
    postInspectionPlansIdInspections: { doneOn: DAY, result: 'ok', inspectorName: 'Angriff' },
    patchInspectionsId: { scope: 'Angriff' },
    putInspectionsIdProof: { fileId: ids.recordsFile, signed: true },
    deleteInspectionsIdProof: removal,
    postInspectionsIdCloseDefect: { closedOn: DAY, note: 'Angriff' },
    postImportsSample: { kind: 'people' },
    putImportsIdMapping: { columns: {} },
    patchImportsIdRowsRowNo: { skip: true },
    postImportsIdCommit: { expected: HASH },
    postAssessments: { title: 'Angriff' },
    patchAssessmentsId: { title: 'Angriff' },
    postAssessmentsIdVersions: { origin: 'own', reason: 'Angriff' },
    postAssessmentsIdClose: { closedOn: DAY, deleteAfter: '2099-01-01' },
    patchAssessmentVersionsId: { assessedBy: 'Angriff' },
    putAssessmentVersionsIdHazards: { hazards: [] },
    postAssessmentVersionsIdRelease: { expected: HASH, reviewOn: '2099-01-01' },
    postMeasures: { text: 'Angriff', responsibleName: 'Angriff', dueOn: '2099-01-01' },
    patchMeasuresId: { text: 'Angriff' },
    postMeasuresIdDone: { doneOn: DAY },
    postMeasuresIdCheck: { checkedOn: DAY, checkedBy: 'Angriff', effective: true },
    postMeasuresIdReopen: removal,
    postFolder: { sections: ['gaps'] },
    postRetentionDelete: { items: [{ type: 'inspection', id: ids.inspections }], expected: HASH },
  };
};
const query = (): Record<string, string> => ({ postSafetyFiles: '?module=workplace', postSafetyFilesSample: '?module=workplace', getEquipmentInspectionSheetPdf: `?planIds=${ids['inspection-plans']}`, postImports: '?kind=people&fileName=angriff.csv' });
/** What a role without the records may never read, and what no agent and no role with hidden birth dates may. */
const PEOPLE = new RegExp(Object.values(EXAMPLE_PEOPLE).map((p) => p.last).join('|'));
const BIRTH = /2010-06-12|12\.06\.2010/;

interface Route { op: string; method: string; path: string }
interface Answer { status: number; type: string; body: string }
let routes: Route[];
let o: SafetyOrg;
let tokens: { agent: string; apiKey: string };

beforeAll(async () => {
  o = await safetyOrg(ctx);
  const { db } = ctx;
  const own = { organization_id: o.organizationId };
  const x = await addExample(db, o.organizationId);
  const one = async (q: { executeTakeFirstOrThrow: () => Promise<{ id: string }> }) => (await q.executeTakeFirstOrThrow()).id;
  ids = {
    'safety-files': x.files.support, recordsFile: await addFile(db, o.organizationId, 'records', 'angriff.pdf'), qualification: x.topics.firstAid,
    // Ben is under 18: his birth date is the one that must not leak.
    employees: x.people.ben, instructions: x.instructions.azubis, topics: x.topics.general, activities: x.activities.Geselle!, 'care-events': x.careEvent,
    equipment: x.equipment.P2, 'inspection-plans': x.plans.P2, inspections: x.inspections.P2, assessments: x.assessment, 'assessment-versions': x.version, measures: x.measures.M2,
    appointments: await one(db.insertInto('appointment').values({ ...own, kind: 'physician', external_name: 'Muster Arbeitsschutzdienst', starts_on: DAY, form: 'none' }).returning('id')),
    imports: await one(db.insertInto('import_run').values({ ...own, kind: 'people', file_name: 'x.csv', sha256: HASH, header: ['Name'] }).returning('id')),
    folder: await addFile(db, o.organizationId, 'folder', 'mappe.pdf'),
  };
  // A measure of somebody on the staff: who reads only the workplace must not learn who.
  await db.updateTable('measure').set({ responsible_name: null, responsible_person_id: x.people.ayla }).where('id', '=', x.measures.M2).execute();
  tokens = await agentTokens(o);
  const doc = ctx.app.swagger() as unknown as { paths: Record<string, Record<string, { operationId: string }>> };
  routes = Object.entries(doc.paths).filter(([path]) => new RegExp(`^/api/v1/(${FIRST})([/.]|$)`).test(path))
    .flatMap(([path, ops]) => Object.entries(ops).map(([method, op]) => ({ op: op.operationId, method: method.toUpperCase(), path: path.replace('/api/v1', '') })));
});

async function hit(r: Route, auth: Record<string, string>): Promise<Answer> {
  const url = `/api/v1${r.path}`.replace('{id}', ids[r.path.split('/')[1]!] ?? NOBODY).replace('{kind}', 'accident_record').replace('{rowNo}', '1') + (query()[r.op] ?? '');
  const raw = right(r.op).marks.includes('R');
  const res = await ctx.app.inject({
    method: r.method as 'POST',
    url,
    headers: { ...auth, 'if-match': '*', ...(r.method === 'POST' ? { 'idempotency-key': crypto.randomUUID() } : {}), ...(raw ? { 'content-type': 'application/octet-stream', 'x-file-name': 'angriff.pdf' } : {}) },
    ...(r.method === 'GET' ? {} : { payload: raw ? Buffer.from('%PDF-1.4 angriff') : ((bodies()[r.op] ?? {}) as object) }),
  });
  return { status: res.statusCode, type: res.statusCode >= 400 ? String(res.json().type).split('/').at(-1)! : '', body: res.body };
}
/** `operation → status type` for every route whose answer is not the expected one. */
async function unexpected(auth: Record<string, string> | (() => Promise<Record<string, string>>), ok: (r: Route, a: Answer) => boolean, only: (r: Route) => boolean = () => true) {
  const out: string[] = [];
  for (const r of routes.filter(only)) {
    const a = await hit(r, typeof auth === 'function' ? await auth() : auth);
    if (!ok(r, a)) out.push(`${r.op} → ${a.status} ${a.type}`);
  }
  return out;
}
const writes = (r: Route) => r.method !== 'GET';
const cookie = (who: keyof SafetyOrg['cookies']) => ({ cookie: o.cookies[who] });

describe('the routes', () => {
  it('are exactly those of the design, with their marks', () => {
    expect(routes.map((r) => r.op).sort()).toEqual(Object.keys(RIGHTS).sort());
    const marked = (mark: string) => Object.keys(RIGHTS).filter((op) => right(op).marks.includes(mark)).sort();
    const of = (test: (r: Route) => boolean) => routes.filter(test).map((r) => r.op).sort();
    expect(of((r) => r.method === 'POST' && `/api/v1${r.path.replace(/\{(\w+)\}/g, ':$1')}` in IDEMPOTENT_ROUTES)).toEqual(marked('I'));
    expect(AGENT_WRITES.filter((op) => op !== 'postTasks').sort()).toEqual(marked('A'));
    // Uploads are writes: agents are refused them as such.
    expect(of((r) => !writes(r) && AGENT_HIDDEN_PATHS.test(r.path))).toEqual(marked('H'));
    expect([...Object.keys(bodies()), ...Object.keys(query())].filter((op) => !(op in RIGHTS))).toEqual([]);
  });
});

describe('attacks', () => {
  it('visitors reach nothing', async () => {
    expect(await unexpected({}, (_, a) => a.status === 401)).toEqual([]);
  });

  it('another organisation finds nothing, whatever its rights', async () => {
    const { createOrganization } = await import('../../src/server/routes/auth.ts');
    const { hashPassword } = await import('../../src/server/auth/password.ts');
    const passwordHash = await hashPassword('ein-sehr-langes-passwort');
    await ctx.db.transaction().execute((tx) => createOrganization(tx, { name: 'Andere Organisation', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremder Vorsitz', passwordHash } }));
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    const foreign = String(login.headers['set-cookie']).split(';')[0]!;
    await enrollTotp(ctx.app, foreign);
    // 404 on each: a 400 would mean the request never reached the check, so `bodies` needs a line.
    expect(await unexpected({ cookie: foreign }, (_, a) => a.status === 404, (r) => r.path.includes('{id}'))).toEqual([]);
    expect(await unexpected({ cookie: foreign }, (_, a) => !PEOPLE.test(a.body) && !a.body.includes(ids.topics!), (r) => !writes(r) && !r.path.includes('{id}'))).toEqual([]);
  });

  it('every role reaches what its rights allow, and nothing else', async () => {
    const roles = (await o.as('owner').get('/roles')).body as { name: string; permissions: Record<string, string> }[];
    const rank = { none: 0, read: 1, write: 2 } as Record<string, number>;
    const may = (permissions: Record<string, string>) => (r: Route) => right(r.op).need.split('+').every((n) => n.split('|').some((m) => { const [module, level] = m.split(':'); return rank[permissions[module!] ?? 'none']! >= rank[level!]!; }));
    for (const [who, name] of [['staff', 'Erfassung'], ['reader', 'Lesezugriff']] as const) {
      const allowed = may(roles.find((x) => x.name === name)!.permissions);
      expect(await unexpected(cookie(who), (_, a) => a.status === 403, (r) => !allowed(r)), name).toEqual([]);
      expect(await unexpected(cookie(who), (_, a) => a.type !== 'forbidden', (r) => allowed(r) && !writes(r)), name).toEqual([]);
    }
    // Lesezugriff hides birth dates; whoever reads only the workplace sees nobody of the staff.
    expect(await unexpected(cookie('reader'), (_, a) => !BIRTH.test(a.body), (r) => !writes(r))).toEqual([]);
    for (const [name, permissions, email] of [['Ablage', { documents: 'write', communication: 'write' }, 'ablage@example.org'], ['Betreuung', { workplace: 'read' }, 'betreuung@example.org']] as const) {
      await o.as('owner').post('/roles', { name, permissions });
      const auth = { cookie: await userWithRole(ctx.app, o.cookies.owner, name, email) };
      const allowed = may(permissions as Record<string, string>);
      expect(await unexpected(auth, (_, a) => a.status === 403, (r) => !allowed(r)), name).toEqual([]);
      expect(await unexpected(auth, (_, a) => a.type !== 'forbidden' && !PEOPLE.test(a.body), (r) => allowed(r) && !writes(r)), name).toEqual([]);
    }
  });

  it('a paper opens only with the right to its module', async () => {
    const records = `/api/v1/safety-files/${ids.recordsFile}`;
    const file = async (url: string, cookie: string) => (await ctx.app.inject({ url, headers: { cookie } })).statusCode;
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'betreuung@example.org', password: 'ein-sehr-langes-passwort' } });
    const care = String(login.headers['set-cookie']).split(';')[0]!;
    expect([await file(records, o.cookies.reader), await file(records, care), await file(`/api/v1/safety-files/${ids['safety-files']}`, care), await file(`/api/v1/safety-files/${ids.folder}`, o.cookies.owner)]).toEqual([200, 403, 200, 404]);
  });

  it('critical actions ask for a fresh confirmation', async () => {
    await ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 3_600_000) }).execute();
    try {
      const critical = (r: Route) => right(r.op).marks.includes('S');
      expect(await unexpected(cookie('owner'), (_, a) => a.type === 'step-up-required', critical)).toEqual([]);
      expect(await unexpected(cookie('owner'), (_, a) => a.type !== 'step-up-required', (r) => !critical(r) && !writes(r))).toEqual([]);
    } finally {
      await ctx.db.updateTable('session').set({ mfa_at: new Date() }).execute();
    }
  });
});

describe('agents and API keys', () => {
  let calls = 0;
  /** A personal token takes a limited number of calls a minute, and that stays so here: a fresh one every 40 calls. */
  const agent = async () => {
    if (++calls % 40 === 0) tokens = await agentTokens(o);
    return { authorization: `Bearer ${tokens.agent}` };
  };
  const both = () => [agent, async () => ({ authorization: `Bearer ${tokens.apiKey}` })];

  it('switched off: every route of the product and the people behind it are closed', async () => {
    await setAgents(ctx.db, o.organizationId, false);
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'agents-disabled')).toEqual([]);
      for (const url of ['/persons', '/tasks', '/audit-events', '/overview/counts']) expect((await ctx.app.inject({ url: `/api/v1${url}`, headers: await auth() })).json().type, url).toMatch(/agents-disabled$/);
    }
  });

  it('switched on: reads and drafts pass, everything else needs the person', async () => {
    await setAgents(ctx.db, o.organizationId, true);
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'person-required', (r) => (writes(r) && !AGENT_WRITES.includes(r.op)) || right(r.op).marks.includes('H'))).toEqual([]);
      expect(await unexpected(auth, (_, a) => a.status !== 403 && !BIRTH.test(a.body), (r) => (writes(r) ? AGENT_WRITES.includes(r.op) : !right(r.op).marks.includes('H')))).toEqual([]);
      for (const url of ['/persons', `/persons/${ids.employees}`]) {
        const r = await ctx.app.inject({ url: `/api/v1${url}`, headers: await auth() });
        expect([r.statusCode, BIRTH.test(r.body)], url).toEqual([200, false]);
      }
      expect((await ctx.app.inject({ method: 'PATCH', url: '/api/v1/organization', headers: { ...(await auth()), 'if-match': '*' }, payload: {} })).json().type).toMatch(/person-required$/);
      expect((await ctx.app.inject({ url: '/api/v1/organization', headers: await auth() })).statusCode).toBe(200);
    }
  });

  it('an agent is offered no tool it could not use', async () => {
    tokens = await agentTokens(o);
    const tools = await names(ctx.app, tokens.agent);
    expect(tools.filter((t) => /^(post|patch|put|delete)/.test(t)).sort()).toEqual([...AGENT_WRITES].sort());
    expect(tools).toEqual(expect.arrayContaining(['getDue', 'getEmployees', 'getInstructionsId']));
    expect(tools.filter((t) => t in RIGHTS && right(t).marks.includes('H'))).toEqual([]);
  });
});
