import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/server/config.ts';
import { createDb } from '../src/server/db.ts';
import { countGroups, standingOf } from '../src/server/safety/standing.ts';
import { DEMO_LOGIN, DEMO_STAFF_LOGIN } from '../src/server/demo/login.ts';
import { seedDemo, wipe } from '../src/server/demo/seed.ts';
import { migrate } from '../src/server/migrate.ts';
import { testDbUrl } from './global-setup.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

describe('demo mode', () => {
  // A leap year and a month's end: the days move with the reset, the groups do not.
  it.each(['2027-03-15', '2028-02-28', '2026-08-31'])('holds 6, 4, 4 and 3 entries on the day of the reset (%s)', async (day) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T10:00:00Z`) });
    try {
      await seedDemo(ctx.db, { reset: true });
      const { id } = await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow();
      expect(countGroups(await standingOf(ctx.db, id, day, { modules: ['records', 'workplace'] }))).toEqual({ now: 6, clarify: 4, soon: 4, filed: 3 });
    } finally {
      vi.useRealTimers();
    }
  }, 60_000);

  it('loads the demo business, refuses a second load without reset, and never touches real data', async () => {
    expect(await seedDemo(ctx.db)).toEqual({ persons: 5 });
    expect((await ctx.db.selectFrom('organization').select('is_demo').executeTakeFirstOrThrow()).is_demo).toBe(true);
    await expect(seedDemo(ctx.db)).rejects.toThrow(/schon geladen/);
    await seedDemo(ctx.db, { reset: true });
    expect(await ctx.db.selectFrom('employment').select('person_id').execute()).toHaveLength(5);
    // Both public accounts sign in after a reset: an admin and a normal user.
    for (const [login, role] of [[DEMO_LOGIN, 'Leitung'], [DEMO_STAFF_LOGIN, 'Erfassung']] as const) {
      const me = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: login });
      expect(me.statusCode, me.body).toBe(200);
      expect(me.json().roles).toEqual([role]);
    }
    // Uploads are locked, so a visitor covers the bare place with the sample sheet, and reads the sample list in again.
    config.demoMode = true;
    try {
      const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: DEMO_STAFF_LOGIN });
      const visitor = client(ctx.app, { cookie: String(login.headers['set-cookie']).split(';')[0]! });
      const gap = async () => (await visitor.get('/due')).body.groups.clarify.find((r: { state: string }) => r.state === 'signature_missing');
      const { instructionId, personId, ...row } = await gap();
      expect(row).toMatchObject({ title: 'Gefahrstoffe', who: 'Demir, Ayla' });
      const sheet = await visitor.post('/safety-files/sample?module=records', {});
      expect(sheet.status, JSON.stringify(sheet.body)).toBe(201);
      const saved = await visitor.put(`/instructions/${instructionId}/proof`, { fileId: sheet.body.id, signedPersonIds: [personId] });
      expect(saved.status, JSON.stringify(saved.body)).toBeLessThan(300);
      expect(await gap()).toBeUndefined();
      expect((await visitor.post('/imports/sample', { kind: 'people' })).status).toBe(201);
    } finally {
      config.demoMode = false;
    }

    await reset(ctx.db);
    await setupOrganization(ctx.app);
    await expect(seedDemo(ctx.db, { reset: true })).rejects.toThrow(/echte Daten/);
  }, 120_000);

  it('locks account and upload routes in the public demo', async () => {
    const cookie = (await setupOrganization(ctx.app)).cookie;
    const admin = client(ctx.app, { cookie });
    config.demoMode = true;
    try {
      expect((await admin.post('/api-tokens', { name: 'x', roleId: '01a00000-0000-7000-8000-000000000000' })).status).toBe(403);
      expect((await admin.post('/users', { name: 'X', email: 'x@example.org', grants: [] })).status).toBe(403);
      // The demo password is public: nobody may change it for everyone else.
      expect((await admin.post('/auth/password', { currentPassword: 'x', newPassword: 'ein-ganz-neues-passwort' })).status).toBe(403);
      expect((await admin.get('/users')).status).toBe(200);
      // Every byte upload is locked, whatever its route (Codex review of #11).
      const raw = (url: string, type = 'application/octet-stream') => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie, 'content-type': type, 'x-file-name': 'a.pdf' }, payload: 'x' });
      expect((await raw('/files')).statusCode).toBe(403);
      // A route DEMO_LOCKED does not name, and the media type in another spelling.
      for (const type of ['application/octet-stream', 'Application/Octet-Stream', 'APPLICATION/OCTET-STREAM; x=1', ' application/octet-stream']) expect((await raw('/safety-files?module=records', type)).json().type, type).toMatch(/\/demo$/);
      // Percent-encoded paths route to the same handler and must hit the same lock.
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/%75sers', headers: { cookie }, payload: { name: 'X', email: 'x@example.org', grants: [] } })).statusCode).toBe(403);
      // Nobody but the demo seed may run setup on a demo instance.
      await reset(ctx.db);
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Fremd', name: 'X Y', email: 'x@example.org', password: 'ein-langes-passwort' } })).statusCode).toBe(403);
    } finally {
      config.demoMode = false;
    }
  });

  it('nobody can lock the shared account with wrong passwords or codes', async () => {
    await reset(ctx.db);
    const cookie = (await setupOrganization(ctx.app)).cookie;
    const { email } = await ctx.db.selectFrom('app_user').select('email').executeTakeFirstOrThrow();
    const wrong = async () => {
      await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: 'falsches-passwort' } });
      await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/step-up', headers: { cookie }, payload: { password: 'falsches-passwort' } });
    };
    const state = () => ctx.db.selectFrom('app_user').select(['failed_logins', 'locked_until']).where('email', '=', email).executeTakeFirstOrThrow();
    config.demoMode = true;
    try {
      for (let i = 0; i < 12; i++) await wrong();
      expect(await state()).toEqual({ failed_logins: 0, locked_until: null });
    } finally {
      config.demoMode = false;
    }
    // Everywhere else they count.
    await wrong();
    expect((await state()).failed_logins).toBeGreaterThan(0);
  });

  it('tells the web app about the demo (both accounts, reset interval) only in demo mode', async () => {
    const off = (await ctx.app.inject({ url: '/api/v1/config' })).json();
    expect(off).toMatchObject({ demo: false, demoLogins: null, demoResetHours: null, language: 'de', languages: ['de', 'en'] });
    config.demoMode = true;
    try {
      const on = (await ctx.app.inject({ url: '/api/v1/config' })).json();
      expect(on.demo).toBe(true);
      expect(on.demoLogins.map((l: { role: string }) => l.role)).toEqual(['Leitung', 'Erfassung']);
      expect(on.demoResetHours).toBe(config.demoResetHours);
    } finally {
      config.demoMode = false;
    }
  });

  it('keeps the migration ledger when wiping', async () => {
    await wipe(ctx.db);
    await expect(migrate(testDbUrl, () => {})).resolves.not.toThrow();
  });

  it('waits for a reset of this database only, not for another demo in the same cluster', async () => {
    const { demoResetting } = await import('../src/server/demo/reset.ts');
    const lock = async (url: string, seen: boolean, at: number) => {
      const other = createDb(url);
      vi.useFakeTimers({ toFake: ['Date'], now: at });
      try {
        await other.connection().execute(async (c) => {
          await sql`select pg_advisory_lock(hashtext('openapp:demo-reset'))`.execute(c);
          expect(await demoResetting(ctx.db)).toBe(seen);
        });
      } finally {
        vi.useRealTimers();
        await other.destroy();
      }
    };
    const elsewhere = new URL(testDbUrl);
    elsewhere.pathname = '/postgres';
    // Later than now: the answer is kept for a second.
    await lock(testDbUrl, true, Date.now() + 10_000);
    await lock(elsewhere.href, false, Date.now() + 20_000);
  });

  it('validates the reset interval and keeps the last reset across restarts', async () => {
    const { demoResetHours } = await import('../src/server/config.ts');
    expect(demoResetHours(undefined)).toBe(24);
    expect(demoResetHours('0')).toBe(0);
    expect(() => demoResetHours('24h')).toThrow(/ganze Zahl/);
    expect(() => demoResetHours('1000')).toThrow();
    const { markDemoReset, resetDemoIfDue } = await import('../src/server/demo/reset.ts');
    await markDemoReset(ctx.db);
    expect(await resetDemoIfDue(ctx.db, 24)).toBe(false);
    expect(await resetDemoIfDue(ctx.db, 0)).toBe(false);
  });
});
