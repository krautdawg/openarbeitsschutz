import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { setMailer } from '../../../src/server/mail/transport.ts';
import { sendDigests } from '../../../src/server/safety/digest.ts';
import { orgToday } from '../../../src/server/tenant.ts';
import type { DueList } from '../../../src/shared/safety/due.ts';
import { checkMail, type Mail } from '../../mail-check.ts';
import { client, reset, testApp, userWithRole } from '../../helpers.ts';
import { addExample, EXAMPLE_EQUIPMENT, EXAMPLE_PEOPLE, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';
import { moveExample } from './shift.ts';

const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());

let o: SafetyOrg;
let x: Example;
beforeEach(async () => {
  config.filesDir = mkdtempSync(join(tmpdir(), 'oas-due-'));
  await reset(db);
  o = await safetyOrg(ctx);
  x = await addExample(db, o.organizationId);
});

/** Of employees only: the text of a measure may name a machine. */
const PEOPLE = new RegExp(`\\b(${Object.values(EXAMPLE_PEOPLE).flatMap((p) => [p.first, p.last]).join('|')})\\b`);
const NAMES = new RegExp([...Object.values(EXAMPLE_PEOPLE).flatMap((p) => [p.first, p.last]), ...Object.values(EXAMPLE_EQUIPMENT).map((e) => e.name)].join('|'));

describe('list on the overview', () => {
  beforeEach(async () => moveExample(db, x, await orgToday(db, o.organizationId)));

  it('has the worked example in its four groups', async () => {
    const r = await o.as('owner').get('/due');
    expect(r.status).toBe(200);
    const { groups, today } = r.body as DueList;
    expect(today).toBe(await orgToday(db, o.organizationId));
    expect([groups.now, groups.clarify, groups.soon, groups.filed].map((g) => g.length)).toEqual([6, 4, 4, 3]);
    for (const [key, rows] of Object.entries(groups)) for (const row of rows) expect(row.group).toBe(key);
  });

  it('shows a role without employees and equipment nothing about them', async () => {
    const cookie = await onlyWorkplace();
    const r = await client(ctx.app, { cookie }).get('/due');
    expect(r.status).toBe(200);
    const rows = Object.values((r.body as DueList).groups).flat();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => !['support', 'review', 'measure'].includes(row.kind))).toEqual([]);
    expect(JSON.stringify(r.body)).not.toMatch(PEOPLE);
  });
});

/** Someone who looks after the workplace part only: no employees, no equipment. */
async function onlyWorkplace() {
  expect((await o.as('owner').post('/roles', { name: 'Nur Beurteilung', permissions: { workplace: 'read' } })).status).toBe(201);
  return userWithRole(ctx.app, o.cookies.owner, 'Nur Beurteilung', 'nur@example.org');
}

describe('weekly mail', () => {
  const sent: Mail[] = [];
  /** 7:00 in Berlin on the reference day, a Monday. */
  const MONDAY = new Date('2027-03-15T06:00:00Z');
  let broken: string | null = null;
  const receive = (users: { user?: string | null; deputy?: string | null }) => db.updateTable('safety_profile').set({ digest_user_id: users.user ?? null, digest_deputy_id: users.deputy ?? null }).where('organization_id', '=', o.organizationId).execute();
  const claims = () => db.selectFrom('digest_sent').select('user_id').execute();
  beforeEach(async () => {
    sent.length = 0;
    broken = null;
    setMailer({ sendMail: async (m: Mail) => { if (m.to === broken) throw new Error('refused'); sent.push(m); return {}; } } as never);
    await receive({ user: o.users.owner, deputy: o.users.staff });
  });
  afterEach(() => setMailer(null));

  it('comes once a week to both people, in their language, with three numbers and no name', async () => {
    await db.updateTable('app_user').set({ ui_language: 'en' }).where('id', '=', o.users.staff).execute();
    await sendDigests(db, new Date('2027-03-15T05:59:00Z'));
    expect(sent).toEqual([]);
    await sendDigests(db, MONDAY);
    await sendDigests(db, MONDAY);
    await sendDigests(db, new Date('2027-03-15T15:00:00Z'));
    expect(sent.map((m) => m.to).sort()).toEqual(['erika@example.org', 'staff@example.org']);
    const [de, en] = ['erika@example.org', 'staff@example.org'].map((to) => sent.find((m) => m.to === to)!) as [Mail, Mail];
    expect(de.subject).toBe('6 Punkte jetzt, 4 zu klären, 4 in den nächsten 30 Tagen');
    expect(en.subject).toBe('6 items now, 4 to clarify, 4 in the next 30 days');
    checkMail(de, 'de', `${config.publicUrl}/app`);
    checkMail(en, 'en', `${config.publicUrl}/app`);
    expect(de.text).toContain('am 15.03.2027');
    expect(en.text).toContain('on 15/03/2027');
    for (const m of sent) {
      expect(m.text).toContain(`${config.publicUrl}/app/`);
      // The three places of the brand frame.
      expect(m.html.match(/<td class="(sheet slip|paint)"/g)).toHaveLength(3);
      expect(m.subject + m.text + m.html).not.toMatch(NAMES);
      expect(m.subject + m.text + m.html).not.toMatch(/Gefahrstoff|Erste-Hilfe|Werkstatt|Spaltkeil/);
    }
    await sendDigests(db, new Date('2027-03-22T06:00:00Z'));
    expect(sent).toHaveLength(4);
  });

  it('comes later in the week when the server was down on Monday, and a quiet Monday is not made up for', async () => {
    await sendDigests(db, new Date('2027-03-17T04:00:00Z'));
    expect(sent).toEqual([]);
    await sendDigests(db, new Date('2027-03-17T08:00:00Z'));
    await sendDigests(db, new Date('2027-03-19T08:00:00Z'));
    expect(sent).toHaveLength(2);
    expect((await db.selectFrom('digest_sent').select('week_of').distinct().execute()).map((r) => r.week_of)).toEqual(['2027-03-15']);
  });

  it('gives the claim back when a mail fails, and the others still get theirs', async () => {
    broken = 'erika@example.org';
    await expect(sendDigests(db, MONDAY)).rejects.toThrow('refused');
    expect(sent.map((m) => m.to)).toEqual(['staff@example.org']);
    expect(await claims()).toEqual([{ user_id: o.users.staff }]);
    broken = null;
    await sendDigests(db, new Date('2027-03-15T07:00:00Z'));
    expect(sent.map((m) => m.to)).toEqual(['staff@example.org', 'erika@example.org']);
  });

  it('counts only what the person may see, and stays silent without anything open', async () => {
    await onlyWorkplace();
    const { id } = await db.selectFrom('app_user').select('id').where('email', '=', 'nur@example.org').executeTakeFirstOrThrow();
    await receive({ user: id });
    sent.length = 0; // the invitation
    await sendDigests(db, MONDAY);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).not.toContain('6 Punkte');
    await db.deleteFrom('digest_sent').execute();
    await db.deleteFrom('measure').execute();
    await db.deleteFrom('care_event').execute();
    await db.deleteFrom('interval_rule').where('topic_id', 'is', null).where('plan_id', 'is', null).execute();
    await db.updateTable('assessment').set({ review_on: '2028-01-01' }).execute();
    await db.insertInto('care_event').values({ organization_id: o.organizationId, kind: 'assessment_support', held_on: '2027-03-01', provided_by: 'Muster', file_id: x.files.support }).execute();
    await db.insertInto('interval_rule').values({ organization_id: o.organizationId, valid_from: '2025-01-01', months: 36, basis: 'own', reason: 'Beispiel' }).execute();
    sent.length = 0;
    await sendDigests(db, MONDAY);
    // What comes up on Wednesday is in the next mail.
    await db.deleteFrom('care_event').execute();
    await sendDigests(db, new Date('2027-03-17T08:00:00Z'));
    expect(sent.map((m) => m.subject)).toEqual([]);
    expect(await claims()).toEqual([{ user_id: id }]);
  });

  it('never goes to demo or paused organisations, closed accounts or open invitations', async () => {
    const quiet = async () => { await sendDigests(db, MONDAY); expect(sent).toEqual([]); expect(await claims()).toEqual([]); };
    await db.updateTable('organization').set({ is_demo: true }).execute();
    await quiet();
    await db.updateTable('organization').set({ is_demo: false, mail_paused_reason: 'bounces' }).execute();
    await quiet();
    await db.updateTable('organization').set({ mail_paused_reason: null }).execute();
    await db.updateTable('app_user').set({ status: 'disabled' }).where('id', '=', o.users.owner).execute();
    await db.updateTable('app_user').set({ invite_token_hash: 'x' }).where('id', '=', o.users.staff).execute();
    await quiet();
    await receive({});
    await quiet();
  });
});
