import type { OverviewCounts } from '../../shared/auth.ts';
import type { UiLang } from '../../shared/lang.ts';
import { text, type TextKey } from '../lang/index.ts';

export interface WaitingRow {
  key: string;
  what: string;
  why: string;
  to: string;
  action: string;
  /** The person may put it off (RemindLater). */
  later?: boolean;
}

/**
 * "Einrichten" on the overview: one row per kind of waiting work beside the due list, built from the counts. Its length is the overview's
 * rail count. Texts in `lang` (default German).
 */
export function waitingRows(c: OverviewCounts | undefined, lang: UiLang = 'de'): WaitingRow[] {
  if (!c) return [];
  const t = (key: TextKey, vars?: Record<string, string | number>) => text(lang, key, vars);
  const rows: WaitingRow[] = [];
  if (c.myTasks) rows.push({ key: 'tasks', what: t(c.myTasks === 1 ? 'overview.waiting.tasks.one' : 'overview.waiting.tasks.many', { count: c.myTasks }), why: t('overview.waiting.tasks.why'), to: '/aufgaben', action: t('overview.waiting.look') });
  if (c.setup.mfa === false) rows.push({ key: 'mfa', what: t('overview.waiting.mfa'), why: t('shell.factor.why'), to: '/einstellungen/sicherheit', action: t('shell.factor.passkey'), later: true });
  const steps = [
    { label: t('overview.setup.business'), done: c.setup.business, to: '/einstellungen/betrieb' },
    { label: t('overview.setup.people'), done: c.setup.people, to: '/uebernahme' },
    { label: t('overview.setup.topics'), done: c.setup.topics, to: '/einstellungen/themen' },
    { label: t('overview.setup.assessment'), done: c.setup.assessment, to: '/beurteilung' },
    { label: t('overview.setup.orgDetails'), done: c.setup.orgDetails, to: '/einstellungen' },
    { label: t('overview.setup.users'), done: c.setup.users, to: '/einstellungen/zugaenge' },
  ].filter((s) => s.done !== null);
  const open = steps.filter((s) => !s.done);
  if (open.length) rows.push({ key: 'setup', what: t('overview.setup.what', { open: open.length, total: steps.length }), why: t('overview.setup.next', { step: open[0]!.label }), to: open[0]!.to, action: t('overview.setup.continue') });
  return rows;
}
