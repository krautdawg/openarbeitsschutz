import { z } from 'zod';
import { email, levelSchema } from './auth.ts';

export const MODULE_LABEL: Record<string, string> = {
  workplace: 'Betrieb und Beurteilung',
  records: 'Unterweisungen und Geräte',
  persons: 'Personen',
  communication: 'Kommunikation',
  documents: 'Dokumente',
  settings: 'Einstellungen',
  audit: 'Protokoll',
  exports: 'Export',
  api: 'API',
};
export const FIELD_LABEL: Record<string, string> = { birth_date: 'Geburtsdatum', email: 'E-Mail', phone: 'Telefon' };
/** Name of the built-in admin role (ov_seed_builtin_roles, migration 1000); built-in roles cannot be renamed. */
export const ADMIN_ROLE = 'Leitung';
export const LEVEL_LABEL = { none: 'Kein Zugriff', read: 'Lesen', write: 'Schreiben' } as const;

export const role = z.object({
  id: z.uuid(),
  name: z.string(),
  builtin: z.boolean(),
  permissions: z.record(z.string(), levelSchema),
  restrictedFields: z.array(z.string()),
});
export type Role = z.infer<typeof role>;

export const roleCreate = z.object({
  name: z.string().trim().min(2).max(80),
  permissions: z.record(z.string(), levelSchema),
  restrictedFields: z.array(z.string()).default([]),
});

export const grantInput = z.object({ roleId: z.uuid() });

export const user = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(['active', 'disabled']),
  invited: z.boolean(),
  lastLoginAt: z.string().nullable(),
  totpEnabled: z.boolean(),
  grants: z.array(z.object({ id: z.uuid(), roleId: z.uuid(), roleName: z.string() })),
});
export type User = z.infer<typeof user>;

export const userCreate = z.object({ name: z.string().trim().min(2).max(120), email, grants: z.array(grantInput).min(1, 'Mindestens eine Rolle.') });
export const userPatch = z.object({ name: z.string().trim().min(2).max(120).optional(), status: z.enum(['active', 'disabled']).optional(), grants: z.array(grantInput).min(1).optional() });
export const inviteResult = z.object({ user, inviteToken: z.string(), expiresAt: z.string(), mailed: z.boolean() });

export const effectivePermissions = z.object({
  modules: z.array(z.object({ module: z.string(), level: levelSchema })),
  restrictedFields: z.array(z.string()),
});

export const apiToken = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  roleId: z.uuid(),
  roleName: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revoked: z.boolean(),
});
export const apiTokenCreate = z.object({
  name: z.string().trim().min(2).max(80),
  roleId: z.uuid(),
  expiresInDays: z.number().int().min(1).max(365).default(365),
});

export const auditEvent = z.object({ id: z.number(), at: z.string(), actor: z.string(), action: z.string(), entityType: z.string(), entityId: z.string().nullable(), diff: z.unknown() });
export const auditQuery = z.object({
  entityType: z.string().max(40).optional(),
  entityId: z.string().max(60).optional(),
  action: z.string().max(60).optional(),
  cursor: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const ACTION_LABEL: Record<string, string> = {
  'organization.setup': 'Organisation eingerichtet',
  'consent.granted': 'Einwilligung erfasst',
  'consent.withdrawn': 'Einwilligung widerrufen',
  'person.legal_hold': 'Löschsperre gesetzt',
  'person.legal_hold_released': 'Löschsperre aufgehoben',
  'person.anonymised': 'Anonymisiert',
  'person.exported': 'Auskunft erstellt',
  'organization.update': 'Stammdaten der Organisation geändert',
    'auth.login': 'Angemeldet',
  'auth.login_failed': 'Anmeldung fehlgeschlagen',
  'auth.login_locked': 'Anmeldung gesperrt',
  'auth.invite_accepted': 'Einladung angenommen',
  'person.updated': 'Stammdaten geändert',
  'user.created': 'Zugang angelegt',
  'user.updated': 'Zugang geändert',
  'user.invited': 'Einladung erstellt',
  'role.created': 'Rolle angelegt',
  'role.updated': 'Rolle geändert',
  'role.deleted': 'Rolle gelöscht',
  'api_token.created': 'API-Schlüssel erstellt',
  'api_token.revoked': 'API-Schlüssel widerrufen',
  'auth.totp_enabled': 'Authenticator-App eingerichtet',
  'auth.totp_failed': 'Falscher Bestätigungscode',
  'auth.totp_reset': 'Zweiter Faktor zurückgesetzt',
  'auth.passkey_registered': 'Passkey hinzugefügt',
  'auth.passkey_removed': 'Passkey gelöscht',
  'auth.login_recovery_code': 'Anmeldung per Wiederherstellungscode',
  'auth.step_up': 'Aktion mit zweitem Faktor bestätigt',
  'auth.step_up_recovery_code': 'Aktion mit Wiederherstellungscode bestätigt',
  'auth.step_up_password': 'Aktion mit dem Passwort bestätigt',
  'auth.step_up_oidc': 'Aktion mit neuer Anmeldung beim Organisations-Konto bestätigt',
  'auth.step_up_failed': 'Bestätigung der Aktion abgelehnt',
  'auth.sessions_revoked': 'Alle anderen Sitzungen abgemeldet',
  'auth.login_oidc': 'Angemeldet über das Organisations-Konto',
  'auth.login_oidc_mfa': 'Angemeldet über das Organisations-Konto, zweiter Faktor vom Anbieter',
  'auth.oidc_linked': 'Organisations-Konto verknüpft',
  'auth.oidc_refused': 'Anmeldung über das Organisations-Konto abgelehnt',
  'settings.oidc': 'Anmeldung über das Organisations-Konto geändert',
  'person.created': 'Person angelegt',
  'person.archived': 'Person archiviert',
  'person.unarchived': 'Person wiederhergestellt',
  'person.letter': 'Brief erstellt',
  'business.updated': 'Angaben zum Betrieb geändert',
  'agents.switched': 'Agentenzugriff umgeschaltet',
  'care_event.created': 'Betreuung eingetragen',
  'care_event.updated': 'Betreuung geändert',
  'care_event.deleted': 'Eintrag zur Betreuung gelöscht',
  'appointment.created': 'Benennung eingetragen',
  'appointment.updated': 'Benennung geändert',
  'elsewhere.updated': 'Ort anderer Unterlagen geändert',
  'activity.created': 'Tätigkeit angelegt',
  'activity.updated': 'Tätigkeit geändert',
  'topic.created': 'Thema angelegt',
  'topic.updated': 'Thema geändert',
  'interval.added': 'Frist festgelegt',
  'employee.created': 'Beschäftigte:n angelegt',
  'employee.updated': 'Beschäftigung geändert',
  'employee.activities': 'Tätigkeiten einer Person geändert',
  'employee.topics': 'Themen einer Person geändert',
  'employee.left': 'Austritt eingetragen',
  'instruction.created': 'Unterweisung geplant',
  'instruction.updated': 'Geplante Unterweisung geändert',
  'instruction.held': 'Unterweisung durchgeführt',
  'instruction.deleted': 'Unterweisung gelöscht',
  'instruction.certificate': 'Bescheinigung eingetragen',
  'proof.attached': 'Nachweis abgelegt',
  'proof.removed': 'Nachweis abgenommen',
  'equipment.created': 'Gerät angelegt',
  'equipment.updated': 'Gerät geändert',
  'equipment.retired': 'Gerät ausgemustert',
  'inspection_plan.created': 'Prüfung für ein Gerät angelegt',
  'inspection_plan.updated': 'Prüfung eines Geräts geändert',
  'inspection.created': 'Prüfergebnis eingetragen',
  'inspection.updated': 'Prüfergebnis geändert',
  'defect.closed': 'Mangel als behoben eingetragen',
  'import.previewed': 'Liste gelesen',
  'import.updated': 'Zuordnung einer Liste geändert',
  'import.committed': 'Liste übernommen',
  'import.undone': 'Übernahme rückgängig gemacht',
  'import.discarded': 'Gelesene Liste verworfen',
  'assessment.created': 'Gefährdungsbeurteilung angelegt',
  'assessment.updated': 'Gefährdungsbeurteilung geändert',
  'assessment.version': 'Neue Fassung begonnen',
  'assessment.draft': 'Entwurf der Beurteilung geändert',
  'assessment.discarded': 'Entwurf der Beurteilung gelöscht',
  'assessment.released': 'Fassung der Beurteilung freigegeben',
  'assessment.closed': 'Gefährdungsbeurteilung beendet',
  'measure.created': 'Maßnahme angelegt',
  'measure.updated': 'Maßnahme geändert',
  'measure.deleted': 'Maßnahme gelöscht',
  'measure.done': 'Maßnahme erledigt',
  'measure.checked': 'Wirksamkeit geprüft',
  'measure.reopened': 'Maßnahme wieder geöffnet',
  'safety_folder.created': 'Mappe erstellt',
  'safety_folder.downloaded': 'Mappe heruntergeladen',
  'retention.deleted': 'Alte Einträge gelöscht',
};

/** Free name for a copy of a role: "Mitarbeit (Kopie)", then "Mitarbeit (Kopie 2)". A copy of a copy counts on instead of stacking. */
export function copyName(name: string, roles: { name: string }[], word = 'Kopie') {
  const original = name.replace(/( \((Kopie|copy)( \d+)?\))+$/, '');
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ` (${word})` : ` (${word} ${n})`;
    const free = original.slice(0, 80 - suffix.length).trimEnd() + suffix;
    if (!roles.some((r) => r.name === free)) return free;
  }
}
