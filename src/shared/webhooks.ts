/** Topics a webhook may subscribe to: business records only (no sign-ins, users, keys or exports). A product adds its own. */
export const WEBHOOK_TOPICS = {
  person: 'Personen',
  employee: 'Beschäftigte',
  instruction: 'Unterweisungen',
  equipment: 'Geräte',
  inspection: 'Prüfungen',
  assessment: 'Beurteilungen',
  measure: 'Maßnahmen',
  task: 'Aufgaben',
  file: 'Dokumente',
} as const;
export type WebhookTopic = keyof typeof WEBHOOK_TOPICS;
