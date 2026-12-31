import { laneTexts } from './lane.ts';

/**
 * Server texts of lane l4, assessment and measures. `de` and `en` hold the same keys, all starting with `assessment.` (mails, files; read with msg()).
 * `problems` pairs every German title, detail and field message of the lane's routes with its English.
 */
export const assessmentTexts = laneTexts({
  de: {},
  en: {},
  problems: [
    ['Diese Beurteilung ist beendet.', 'This assessment has ended.'],
    ['Lege eine neue an.', 'Create a new one.'],
    ['Der Entwurf hat sich geändert.', 'The draft has changed.'],
    ['Lade die Seite neu, und schau ihn noch einmal an.', 'Reload the page and look at it again.'],
    ['Der Tag der nächsten Überprüfung ist schon vorbei.', 'The day of the next review has passed already.'],
    ['Bitte einen Tag ab heute angeben.', 'Please give a day from today onwards.'],
    ['Bitte eintragen, wann beurteilt wurde.', 'Please enter when the assessment was made.'],
    ['Bitte eintragen, wer beurteilt hat.', 'Please enter who made the assessment.'],
    ['Bitte die Datei ablegen.', 'Please file the document.'],
    ['Bitte mindestens eine Gefährdung eintragen.', 'Please enter at least one hazard.'],
    ['Zu einer Gefährdung mit Handlungsbedarf fehlt die Maßnahme.', 'A hazard that needs action has no measure.'],
    ['Noch ohne Maßnahme: {names}.', 'Still without a measure: {names}.'],
    ['Es gibt noch keine freigegebene Fassung.', 'There is no released version yet.'],
    ['Den Tag der nächsten Überprüfung trägst Du mit der Freigabe ein.', 'You enter the day of the next review with the release.'],
    ['Es gibt noch einen Entwurf.', 'There is still a draft.'],
    ['Gib ihn zuerst frei, oder lösche ihn.', 'Release or delete it first.'],
    ['Das ist das eigene Formular.', 'This is the own form.'],
    ['Datei und Werkzeug gehören zu einer Fassung aus einem anderen Werkzeug.', 'File and tool belong to a version from another tool.'],
    ['Diese Fassung ist eine Datei aus einem anderen Werkzeug.', 'This version is a file from another tool.'],
    ['Die Gefährdungen stehen in der Datei.', 'The hazards are in the file.'],
    ['Eine Gefährdung in der Liste ist nicht bekannt.', 'A hazard in the list is not known.'],
    ['Lade die Seite neu. Eine neue Gefährdung hat noch keinen Schlüssel.', 'Reload the page. A new hazard has no key yet.'],
    ['Diese Maßnahme ist schon erledigt.', 'This measure is done already.'],
    ['Öffne sie wieder, wenn der Eintrag nicht stimmt.', 'Reopen it if the entry is wrong.'],
    ['Diese Gefährdung steht nicht in der Beurteilung.', 'This hazard is not in the assessment.'],
    ['Bitte eine Gefährdung dieser Beurteilung wählen.', 'Please choose a hazard of this assessment.'],
    ['Diese Maßnahme lässt sich nicht ablösen.', 'This measure cannot be followed up.'],
    ['Bitte eine Maßnahme derselben Beurteilung wählen, die nicht gewirkt hat.', 'Please choose a measure of the same assessment that did not work.'],
    ['Diese Maßnahme ist schon abgelöst.', 'This measure has been followed up already.'],
    ['Arbeite an der Maßnahme weiter, die ihr folgt.', 'Continue with the measure that follows it.'],
    ['Bitte eine andere Person wählen.', 'Please choose another person.'],
    ['Die Wirksamkeit ist schon eingetragen.', 'The effect has been entered already.'],
    ['Öffne die Maßnahme wieder, wenn der Eintrag nicht stimmt.', 'Reopen the measure if the entry is wrong.'],
    ['Diese Maßnahme ist noch offen.', 'This measure is still open.'],
  ],
});
