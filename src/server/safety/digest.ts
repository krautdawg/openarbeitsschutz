import { addDays, formatDate } from '../../shared/dates.ts';
import type { Db } from '../db.ts';
import { msg } from '../lang/index.ts';
import { countLines, mailHtml } from '../mail/html.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { loadGrants, type Actor } from '../policy.ts';
import { appUrlOf } from '../tenant.ts';
import { countGroups, dueModules, standingOf } from './standing.ts';

/** From this hour on, in the organisation's time zone. */
const FROM_HOUR = 7;
/** Hour and day where the organisation is, and the Monday of that week. */
function localTime(timeZone: string, now: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return { hour: Number(p.hour), day, monday: addDays(day, -((new Date(day).getUTCDay() + 6) % 7)) };
}

/**
 * Weekly mail with three numbers and a link (design.md §3.6): once per person and week (`digest_sent`), on the
 * first run after 7:00 of the organisation, so usually on Monday and later when the server was down then, without a name, a machine or a topic. It goes to the two accounts the business has
 * chosen, each with the numbers their rights allow. Called every hour (index.ts).
 */
export async function sendDigests(db: Db, now = new Date()): Promise<void> {
  const orgs = await db.selectFrom('organization as o').innerJoin('safety_profile as p', 'p.organization_id', 'o.id').selectAll('o').select(['p.digest_user_id', 'p.digest_deputy_id'])
    .where('o.is_demo', '=', false).where('o.mail_paused_reason', 'is', null).execute();
  let failed: unknown;
  for (const org of orgs) {
    const { monday, hour, day: today } = localTime(org.time_zone, now);
    const chosen = [org.digest_user_id, org.digest_deputy_id].filter((id) => id !== null);
    if (hour < FROM_HOUR || !chosen.length) continue;
    // Not to people who never accepted their invitation.
    const users = await db.selectFrom('app_user').select(['id', 'name', 'email', 'ui_language']).where('organization_id', '=', org.id).where('id', 'in', chosen).where('status', '=', 'active').where('invite_token_hash', 'is', null)
      .where((eb) => eb.not(eb.exists(eb.selectFrom('digest_sent as s').select('s.user_id').whereRef('s.user_id', '=', 'app_user.id').where('s.week_of', '=', monday)))).execute();
    for (const user of users) {
      const actor: Actor = { kind: 'user', id: user.id, userId: user.id, name: user.name, organizationId: org.id, grants: await loadGrants(db, user.id) };
      const modules = dueModules(actor);
      const counts = countGroups(modules.length ? await standingOf(db, org.id, today, { modules }) : []);
      const open = counts.now + counts.clarify + counts.soon;
      const lang = user.ui_language ?? 'de';
      const numbers = countLines(lang, counts);
      // "6 Punkte jetzt, 4 zu klären": the first number carries the noun.
      const subject = numbers.replaceAll('\n', ', ').replace(/^\d+/, (n) => `${n} ${msg(lang, n === '1' ? 'due.mail.item' : 'due.mail.items')}`);
      const text = [
        msg(lang, 'due.mail.hello', { name: user.name }),
        msg(lang, 'due.mail.intro', { day: lang === 'en' ? today.split('-').reverse().join('/') : formatDate(today) }),
        numbers,
        `${msg(lang, 'due.mail.button')}: ${appUrlOf(org)}/`,
        msg(lang, 'due.mail.why'),
      ].join('\n\n');
      // The row is the claim: a second server or the next hour finds it and stays silent. A mail that fails gives it back.
      const claim = await db.insertInto('digest_sent').values({ organization_id: org.id, user_id: user.id, week_of: monday }).onConflict((oc) => oc.doNothing()).returning('user_id').executeTakeFirst();
      // Nothing open is this week's news too: what comes up on Wednesday is in the next mail.
      if (!claim || !open) continue;
      const sender = senderOf(org);
      try {
        await mailer().sendMail({ from: { name: sender.name, address: sender.address }, replyTo: sender.replyTo ?? undefined, to: user.email, subject, text, html: mailHtml({ lang, subject, text, base: appUrlOf(org), counts }) });
      } catch (err) {
        await db.deleteFrom('digest_sent').where('user_id', '=', user.id).where('week_of', '=', monday).execute();
        failed = err;
      }
    }
  }
  // One bad address must not keep the others from their mail; the hourly log still gets the error.
  if (failed) throw failed;
}
