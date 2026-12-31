import { Problem } from '../http/problem.ts';

const field = (type: string, title: string, name: string, message: string) => new Problem(422, type, title, undefined, { errors: [{ field: name, message }] });
const taken = (type: string, title: string) => new Problem(409, type, title, 'Nimm den vorhandenen Eintrag oder wähle einen anderen Namen.');
const ours = (type: string, title: string) => new Problem(500, type, title, 'Das ist ein Fehler der App. Es wurde nichts gespeichert.');

/**
 * What the named constraints and triggers of migrations 1000 to 1002 mean for a person (design.md §1.1). The error handler
 * asks here first. A route that can say more, such as which hazard still has no measure, throws the same type itself.
 */
const REFUSALS: Record<string, () => Problem> = {
  interval_above_statute: () => field('interval-above-statute', 'Hier sind höchstens zwölf Monate erlaubt.', 'months', 'Die Verordnung zu diesem Thema verlangt die Unterweisung mindestens einmal im Jahr.'),
  interval_months: () => field('interval-months', 'Die Frist ist nicht klar.', 'months', 'Bitte eine Zahl von Monaten oder „einmalig“ angeben.'),
  interval_basis: () => field('interval-basis', 'Es fehlt, woher die Frist kommt.', 'basis', 'Bitte die Quelle angeben oder die eigene Festlegung begründen.'),
  interval_day_key: () => new Problem(409, 'interval-day-key', 'Für diesen Tag gibt es schon eine Frist.', 'Lade die Seite neu, und schau, welche Frist jetzt eingetragen ist.'),
  interval_fixed: () => ours('interval-fixed', 'Eine Frist wird nicht geändert, sondern durch eine neue abgelöst.'),
  interval_subject: () => ours('interval-subject', 'Die Frist gehört zu zwei Dingen zugleich.'),
  topic_fixed: () => new Problem(409, 'topic-fixed', 'Art und Verordnung eines Themas bleiben, wie sie sind.', 'Lege ein neues Thema an, und beende dieses.'),
  topic_signature: () => field('topic-signature', 'Bei Gefahrstoffen gehört die Unterschrift dazu.', 'needsSignature', 'Die Gefahrstoffverordnung verlangt, dass die Unterwiesenen unterschreiben.'),
  topic_frame: () => field('topic-frame', 'Eine Verordnung passt nur zu einer Unterweisung.', 'frame', 'Bitte bei einer Bescheinigung keine Verordnung wählen.'),
  instruction_topic_kind: () => field('instruction-topic-kind', 'Thema und Eintrag passen nicht zusammen.', 'topicIds', 'Unterweisungen und Bescheinigungen werden getrennt eingetragen.'),
  proof_fixed: () => new Problem(409, 'proof-fixed', 'Zu diesem Eintrag ist ein Nachweis abgelegt.', 'Nimm den Nachweis zuerst ab, dann kannst Du die Angaben berichtigen.'),
  signed_without_sheet: () => field('signed-without-sheet', 'Zu dieser Unterweisung ist noch keine Liste abgelegt.', 'signedPersonIds', 'Eine Unterschrift lässt sich erst abhaken, wenn die Liste abgelegt ist.'),
  inspection_signed: () => field('inspection-signed', 'Die Unterschrift lässt sich noch nicht abhaken.', 'signed', 'Dafür braucht es den Prüfbericht und den Namen der prüfenden Person.'),
  participant_signed: () => field('participant-signed', 'Wer nicht da war, hat nicht unterschrieben.', 'signedPersonIds', 'Bitte nur Personen abhaken, die teilgenommen haben.'),
  instruction_when: () => field('instruction-when', 'Es fehlt ein Tag.', 'plannedFor', 'Bitte angeben, wann die Unterweisung ist oder war.'),
  instruction_sheet: () => field('instruction-sheet', 'Diese Unterweisung ist noch nicht durchgeführt.', 'fileId', 'Trage zuerst ein, wann sie war und wer dabei war.'),
  instruction_month: () => field('instruction-month', 'Der Monat ist nicht richtig gespeichert.', 'heldOn', 'Ist nur der Monat bekannt, gilt sein erster Tag.'),
  inspection_month: () => field('inspection-month', 'Der Monat ist nicht richtig gespeichert.', 'doneOn', 'Ist nur der Monat bekannt, gilt sein erster Tag.'),
  inspection_next: () => field('inspection-next', 'Die nächste Prüfung liegt nicht nach dieser.', 'nextDueOn', 'Bitte einen späteren Tag angeben.'),
  inspection_defect: () => field('inspection-defect', 'Ergebnis und Mangel passen nicht zusammen.', 'defect', 'Bitte den Mangel beschreiben, oder das Ergebnis ohne Mangel wählen.'),
  defect_closed: () => field('defect-closed', 'Der Mangel lässt sich so nicht schließen.', 'closedOn', 'Bitte angeben, was getan wurde, und einen Tag ab der Prüfung.'),
  version_frozen: () => new Problem(409, 'version-frozen', 'Diese Fassung ist freigegeben und bleibt, wie sie ist.', 'Beginne eine neue Fassung.'),
  version_one_draft: () => new Problem(409, 'version-one-draft', 'Es gibt schon einen Entwurf.', 'Arbeite an ihm weiter, oder lösche ihn.'),
  version_reason: () => field('version-reason', 'Es fehlt, warum es eine neue Fassung gibt.', 'reason', 'Bitte kurz begründen.'),
  version_released: () => field('version-released', 'Für die Freigabe fehlen Angaben.', 'assessedOn', 'Bitte eintragen, wann und von wem beurteilt wurde.'),
  measure_who: () => field('measure-who', 'Es ist nicht klar, wer die Maßnahme umsetzt.', 'responsibleName', 'Bitte entweder eine Person wählen oder einen Namen angeben.'),
  measure_checked: () => field('measure-checked', 'Die Wirksamkeit lässt sich so nicht eintragen.', 'checkedOn', 'Bitte Tag, Namen und Ergebnis angeben, und erst nachdem die Maßnahme erledigt ist.'),
  measure_ineffective: () => field('measure-ineffective', 'Es fehlt, was nicht gewirkt hat.', 'note', 'Bitte kurz beschreiben.'),
  measure_done_file: () => field('measure-done-file', 'Die Maßnahme ist noch nicht erledigt.', 'fileId', 'Trage zuerst den Tag ein, dann den Beleg.'),
  measure_hazard: () => field('measure-hazard', 'Die Gefährdung gehört zu keiner Beurteilung.', 'hazardKey', 'Bitte zuerst die Beurteilung wählen.'),
  measure_replaces: () => field('measure-replaces', 'Eine Maßnahme kann sich nicht selbst ablösen.', 'replacesId', 'Bitte die Maßnahme wählen, die nicht gewirkt hat.'),
  assessment_closed: () => field('assessment-closed', 'Die beiden Tage passen nicht zusammen.', 'deleteAfter', 'Bitte angeben, seit wann die Beurteilung nicht mehr gilt und ab wann sie gelöscht werden darf.'),
  activity_maternity: () => field('activity-maternity', 'Ergebnis und Tag gehören zusammen.', 'maternityCheckedOn', 'Bitte beides angeben oder beides leer lassen.'),
  appointment_who: () => field('appointment-who', 'Es ist nicht klar, wer benannt ist.', 'externalName', 'Bitte entweder eine Person wählen oder einen Namen angeben.'),
  appointment_scope: () => field('appointment-scope', 'Bei übertragenen Pflichten fehlt der Umfang.', 'scope', 'Bitte Verantwortungsbereich und Befugnisse angeben.'),
  appointment_period: () => field('appointment-period', 'Das Ende liegt vor dem Beginn.', 'endsOn', 'Der letzte Tag muss nach dem ersten liegen.'),
  employment_period: () => field('employment-period', 'Das Ende liegt vor dem Beginn.', 'endsOn', 'Der letzte Tag muss nach dem ersten liegen.'),
  profile_deputy: () => field('profile-deputy', 'Vertretung und erste Person sind dieselbe.', 'digestDeputyId', 'Bitte zwei verschiedene Personen wählen.'),
  activity_name_key: () => taken('activity-name-key', 'Eine Tätigkeit mit diesem Namen gibt es schon.'),
  topic_name_key: () => taken('topic-name-key', 'Ein Thema mit diesem Namen gibt es schon.'),
  plan_name_key: () => taken('plan-name-key', 'Diese Prüfung gibt es bei dem Gerät schon.'),
  equipment_number_key: () => new Problem(409, 'equipment-number-key', 'Ein Gerät mit dieser Nummer gibt es schon.', 'Jede Nummer gibt es nur einmal, auch bei ausgemusterten Geräten.'),
};
export const REFUSED = Object.keys(REFUSALS);

/** The problem for a named constraint, or null when it is none of ours (the chassis then answers `conflict`). */
export const refusalOf = (constraint: string | undefined): Problem | null => (constraint && Object.hasOwn(REFUSALS, constraint) ? REFUSALS[constraint]!() : null);
