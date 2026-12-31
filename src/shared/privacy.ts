import { z } from 'zod';

export const CONSENT_PURPOSES = ['newsletter', 'photos', 'phone_list', 'other'] as const;
export const CONSENT_PURPOSE_LABEL = { newsletter: 'Newsletter per E-Mail', photos: 'Fotos auf Website und in sozialen Medien', phone_list: 'Kontaktdaten in einer Telefonliste', other: 'Sonstiges' } as const;
export const CONSENT_SOURCES = ['form', 'portal', 'paper', 'admin'] as const;
export const CONSENT_SOURCE_LABEL = { form: 'Online-Antrag', portal: 'Selbst online erteilt', paper: 'Auf Papier', admin: 'Mündlich, von der Verwaltung erfasst' } as const;

/** Retention shown in the settings. The rules for instructions, inspections and assessments stand on their own page (Einstellungen → Aufbewahrung). */
export const RETENTION_CLASSES = [
  { name: 'Unterweisungen, Prüfungen, Beurteilungen, Maßnahmen', period: 'Einstellbar, mit Vorschlag und Bestätigung', basis: 'Einstellungen → Aufbewahrung, mit der Quelle je Art' },
  { name: 'Mappe und Gesamtexport', period: '7 Tage', basis: 'Jederzeit neu erstellbar' },
  { name: 'Daten archivierter Personen', period: 'Einstellbar (Standard 36 Monate)', basis: 'Art. 5 Abs. 1 lit. e, Art. 17 DSGVO: nur so lange wie erforderlich' },
] as const;

export const consentInput = z.object({
  purpose: z.enum(CONSENT_PURPOSES),
  label: z.string().trim().min(1).max(200).nullable().optional(),
  source: z.enum(CONSENT_SOURCES),
  textVersion: z.string().trim().max(100).nullable().optional(),
});

export const consent = z.object({
  id: z.uuid(),
  purpose: z.enum(CONSENT_PURPOSES),
  label: z.string().nullable(),
  source: z.enum(CONSENT_SOURCES),
  textVersion: z.string().nullable(),
  grantedAt: z.string(),
  withdrawnAt: z.string().nullable(),
  withdrawnSource: z.enum(CONSENT_SOURCES).nullable(),
});
export type Consent = z.infer<typeof consent>;

export const privacyState = z.object({ consents: z.array(consent), legalHoldReason: z.string().nullable(), anonymisedAt: z.string().nullable(), blockers: z.array(z.string()),
  /** What an anonymisation leaves because it is on paper or typed by hand; it goes with its own record. */
  remains: z.array(z.string()) });
export type PrivacyState = z.infer<typeof privacyState>;

/** `since`: the day the person was last changed (archived). */
export const reviewItem = z.object({ personId: z.uuid(), name: z.string(), since: z.string(), blockers: z.array(z.string()) });
export type ReviewItem = z.infer<typeof reviewItem>;
