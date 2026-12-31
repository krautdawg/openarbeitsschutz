import { laneTexts } from './lane.ts';

/**
 * Server texts of lane l2, people and instructions. `de` and `en` hold the same keys, all starting with `instructions.` (mails, files; read with msg()).
 * `problems` pairs every German title, detail and field message of the lane's routes with its English.
 */
export const instructionsTexts = laneTexts({
  de: {},
  en: {},
  problems: [
    ['Trage es mit „Angaben korrigieren“ bei der Unterweisung nach, und lege die Liste dann ab.', 'Add it to the instruction with “Correct the entry”, then file the list.'],
    ['Beschäftigte:r', 'Employee'],
    ['Die Unterweisung ist schon durchgeführt.', 'The instruction has already been held.'],
    ['Ab jetzt ändert sie nur ein Mensch.', 'From now on only a person changes it.'],
    ['Eine Bescheinigung wird nicht geändert.', 'A certificate is not changed.'],
    ['Lösche den Eintrag, und trage sie neu ein.', 'Delete the entry and enter it again.'],
    ['Zu einer Bescheinigung gibt es keine Liste.', 'There is no list to sign for a certificate.'],
    ['Eine der Personen ist nicht mehr im Betrieb.', 'One of the people no longer works here.'],
    ['Bitte nur Personen wählen, die noch beschäftigt sind.', 'Please choose only people who still work here.'],
    ['Zu diesem Eintrag ist kein Nachweis abgelegt.', 'No proof is on file for this entry.'],
    ['Bei einer durchgeführten Unterweisung bleiben Anlass und unterweisende Person eingetragen.', 'Occasion and instructor stay on record once an instruction has been held.'],
    ['Bei Gefahrstoffen fehlt noch etwas.', 'Something is still missing for hazardous substances.'],
    ['Zu Gefahrstoffen wird mündlich unterwiesen, § 14 Abs. 2 GefStoffV.', 'Instruction on hazardous substances is given orally, section 14 (2) GefStoffV (hazardous substances ordinance).'],
    ['Bitte festhalten, worum es ging, § 14 Abs. 2 GefStoffV.', 'Please record what it was about, section 14 (2) GefStoffV (hazardous substances ordinance).'],
    ['Es war niemand dabei.', 'Nobody was there.'],
    ['Bitte mindestens eine Person anhaken. Fand die Unterweisung nicht statt, ändere den Tag oder sage sie ab.', 'Please tick at least one person. If the instruction did not take place, change the day or cancel it.'],
  ],
});
