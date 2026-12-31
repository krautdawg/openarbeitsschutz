# Anleitung

[English](guide.md)

Für Betriebe mit wenigen Beschäftigten in Deutschland, die ihre Unterlagen zum Arbeitsschutz an einem Ort führen wollen. Fett gedruckte Wörter stehen genau so in der App. Alles hier kannst Du vorher in der [Demo](https://openarbeitsschutz.saas-killer.de/app/anmelden) ausprobieren, bitte ohne echte Daten. Eigene Dateien nimmt die Demo nicht an, dafür gibt es erfundene Beispiele. Wie man OpenArbeitsschutz auf einem Server installiert, steht in [operations.md](operations.md).

Die App findet keine Gefährdungen für Dich. Das machen die kostenlosen Programme der Unfallversicherungsträger besser, sie kennen Deine Branche. Fang dort an und leg das Ergebnis hier ab. Mehr dazu unter [Grenzen und Quellen](grenzen-und-quellen.md).

## Was Du auf einen Blick siehst

Stell Dir eine Werkzeugwand vor: Für jedes Teil ist der Umriss aufgemalt. So hat hier jede Unterweisung und jede Prüfung ihren Platz. Ein Blatt deckt ihn ab, sobald Datum **und** Nachweis da sind. Rostrot heißt: Hier fehlt etwas. Daneben steht es immer auch als Wort.

| Wort | Was es heißt | Was Du tust |
|---|---|---|
| **Nachweis abgelegt** | Datum und Papier sind da | Nichts |
| **bald fällig** | Der Tag liegt in den nächsten 30 Tagen | Termin planen |
| **überfällig** | Der Tag ist vorbei | Nachholen und eintragen |
| **Unterschrift fehlt** | Auf der Liste hat noch niemand diese Unterschrift gesehen | Liste ansehen, Unterschrift abhaken |
| **Nachweis fehlt** | Der Tag steht da, das Papier nicht | Foto oder PDF ablegen |
| **Datum unklar** | In Deiner Liste stand zum Beispiel nur „ja“ | Tag heraussuchen und eintragen |
| **Mangel offen** | Bei einer Prüfung wurde etwas gefunden | Beheben lassen und eintragen |
| **Frist festlegen** | Niemand hat gesagt, wie oft | Frist und Quelle eintragen |
| **vor Arbeitsbeginn** | Die Person fängt erst noch an | Vor dem ersten Tag unterweisen |
| **nicht eingetragen** | Dazu gibt es gar nichts | Eintragen oder planen |

## 1. Einrichten

Die **Übersicht** führt Dich durch die ersten Schritte. Jeder kann warten.

1. **Einstellungen → Betrieb:** Wähl Deinen Unfallversicherungsträger, meist eine Berufsgenossenschaft. Beim ersten Speichern legt die App fünf Themen an, zum Beispiel „Allgemeine Unterweisung“. Unter **Wochenmail** bestimmst Du, wer die E-Mail bekommt und wer vertritt.
2. **Einstellungen → Betreuung:** Trag ein, wer Euch als Betriebsarzt und Fachkraft für Arbeitssicherheit betreut, und leg das Papier dazu ab. Hier stehen auch Ersthelfer:innen. Unter **Anderswo geführt** notierst Du, wo Verbandbuch, Vorsorgekartei und Gefahrstoffverzeichnis liegen. Die Inhalte gehören nicht in die App.
3. **Einstellungen → Themen und Fristen:** Bei jeder Frist steht, wer sie gesetzt hat: Vorschrift, Unfallversicherungsträger, Richtwert oder Du selbst. Für VBG, BGN und BGW sind einige Werte hinterlegt. Bei jedem anderen Träger trägst Du Wert und Quelle mit **Neue Frist festlegen** selbst ein. Hier legst Du auch Tätigkeiten an, zum Beispiel Küche oder Lager. Eine Tätigkeit bringt ihre Themen zu allen, die sie ausüben.
4. **Beschäftigte und Geräte:** aus einer Liste (Abschnitt 2) oder von Hand mit **Neue Person** und **Neues Gerät**.
5. **Einstellungen → Zugänge:** Mit **Zugang anlegen** holst Du andere dazu. Die Rolle **Leitung** darf alles. **Erfassung** trägt Unterweisungen und Prüfungen ein. **Lesezugriff** sieht nur und bekommt keine Geburtsdaten, zum Beispiel für die Fachkraft von außen. Beschäftigte brauchen keinen Zugang.
6. **Einstellungen → Sicherheit:** Richte einen zweiten Faktor ein, am einfachsten mit **Passkey hinzufügen**. Er ist keine Pflicht, aber sehr empfohlen. Nutzt Du eine Authenticator-App, bewahr die Wiederherstellungscodes getrennt vom Handy auf.

Habt Ihr einen Betriebsrat, beteilige ihn, bevor Ihr anfangt. Sag den Beschäftigten, was gespeichert wird; ein [Muster](muster-information-beschaeftigte.md) liegt bei.

## 2. Eine vorhandene Liste übernehmen

Unter **Beschäftigte** führt **Bestand übernehmen** dorthin. Die App liest XLSX und CSV, höchstens 5 MB, 2.000 Zeilen und 100 Spalten.

> Getestet haben wir das nur mit Listen, die wir erfunden haben. Vergleich die Vorschau deshalb mit Deiner Datei.

1. Wähl, was in der Liste steht: Beschäftigte oder Geräte. Dann nimmst Du die Datei.
2. Du siehst eine Vorschau. Noch ist nichts eingetragen. Unter **Spalten** kannst Du ändern, was wohin gehört. Spalten ohne Feld speichert die App nicht.
3. **Ist das dieselbe Person?** erscheint, wenn es einen Namen schon gibt. Die App entscheidet das nie selbst.
4. **Das konnten wir nicht lesen** zeigt Stellen, die wegbleiben. Der Rest der Zeile kommt mit.
5. **So übernehmen** trägt alles ein. Danach steht dort „Nachweis fehlt“ oder „Unterschrift fehlt“, denn eine Liste ist noch kein Nachweis.

Mit **Rückgängig machen** verschwindet alles wieder, was die Liste angelegt hat. Das geht, solange niemand mit den Einträgen weitergearbeitet hat. Eine Vorschau, die niemand übernimmt, wird nach 14 Tagen gelöscht.

Unter 18 Jahren gilt die halbjährliche Frist. Dafür braucht die App das Geburtsdatum, sonst rechnet sie wie bei Erwachsenen.

## 3. Jede Woche

Montags kommt die Wochenmail mit drei Zahlen und einem Link, ohne Namen, solange etwas offen ist. In der App hat die Übersicht vier Gruppen: **Jetzt**, **Zu klären**, **In den nächsten 30 Tagen** und **Abgelegt**. Jede Zeile nennt den nächsten Schritt.

Darunter steht unter **Nicht eingetragen**, wozu es noch gar keine Angaben gibt. Eine kurze Liste heißt also nicht, dass alles da ist.

## 4. Eine Unterweisung

1. **Unterweisungen → Unterweisung planen:** Thema, Tag und Personen. Angehakt ist, wer dazu noch etwas offen hat. **Termin anlegen**.
2. **Liste drucken** und unterschreiben lassen.
3. Hak an, wer da war, und wähl **Als durchgeführt eintragen**. Wer fehlt, bleibt offen. Mit **Nachholtermin anlegen** planst Du gleich den nächsten Tag.
4. Unter **Foto der unterschriebenen Liste** legst Du das Blatt ab. Dann hakst Du an, wessen Unterschrift Du darauf siehst, und wählst **Unterschriften speichern**.

Stehen mehrere Tage auf einem Blatt, legst Du es unter **Eine Liste für mehrere Tage** einmal ab. Einen Kurs, zum Beispiel Erste Hilfe, trägst Du mit **Bescheinigung eintragen** ein.

Bei Gefahrstoffen fragt die App nach dem Inhalt und ob mündlich unterwiesen wurde. Kommt der Eintrag aus Deiner Liste, trägst Du beides mit **Angaben korrigieren** nach.

Heb das unterschriebene Blatt auf. Ob ein Foto allein bei Gefahrstoffen genügt, haben wir in keiner Quelle geklärt gefunden.

## 5. Eine Prüfung

1. Öffne das Gerät unter **Geräte**. Mit **Prüfung hinzufügen** legst Du fest, was geprüft wird. Ein Gerät kann mehrere Prüfungen haben.
2. **Frist festlegen:** Für die meisten Geräte entscheidet der Betrieb selbst, wie oft geprüft wird, und schreibt den Grund dazu.
3. **Prüfung eintragen:** Tag, Ergebnis und Name der prüfenden Person. Mit **Prüfbericht ablegen** kommt der Bericht dazu.
4. Ein Mangel bleibt offen, auch nach einer späteren guten Prüfung, bis Du **Mangel behoben** wählst und sagst, was getan wurde.

Ein leeres Blatt für alles, was ansteht, druckst Du mit **Prüfblatt drucken**. Ist ein Gerät weg, wähl **Ausmustern**, die Berichte bleiben.

Für Krane, Flüssiggasanlagen, Bühnentechnik und überwachungsbedürftige Anlagen gibt es beim Gerät je ein Kästchen. Dann rechnet die App die nächste Frist ab dem alten Tag, auch wenn zu spät geprüft wurde. Bei überwachungsbedürftigen Anlagen kennt sie die Höchstfrist nicht: Übernimm den Tag aus dem Prüfbericht.

## 6. Beurteilung und Maßnahmen

Unter **Beurteilung** wählst Du **Beurteilung ablegen**. Entweder nimmst Du die **Datei aus einem anderen Werkzeug** oder das **Eigenes Formular** und trägst Gefährdungen selbst ein. Eine Beurteilung braucht Fachkunde: Betriebsarzt und Fachkraft unterstützen Dich dabei.

- **Fassung freigeben** macht sie fest. Danach ändert sich nichts mehr daran. Für Neues beginnst Du eine **Neue Fassung**.
- Jede Maßnahme hat eine verantwortliche Person und einen Tag.
- Erledigt ist noch nicht wirksam. Mit **Wirksamkeit prüfen** trägst Du nach, ob sie geholfen hat. Wirkt sie nicht, bleibt sie offen, bis eine neue sie ablöst.

## 7. Jemand fängt an oder geht

**Neue Person** mit dem ersten Arbeitstag und den Tätigkeiten. Vor diesem Tag steht dort „vor Arbeitsbeginn“. Ist jemand unter 18, hak **Ist unter 18** an.

Geht jemand, wähl bei der Person **Austritt eintragen**. Sie verschwindet nach dem letzten Tag aus den Listen, ihre Nachweise bleiben, bis die Aufbewahrung endet.

## 8. Wenn jemand Unterlagen sehen will

Unter **Mappe** wählst Du die Abschnitte und dann **PDF erstellen**. Die Mappe nennt auch, was fehlt. Das kannst Du nicht weglassen. DOCX und XLSX lassen sich nicht einfügen, sie stehen nur mit Namen darin.

Sieh die Mappe durch, bevor Du sie aus der Hand gibst: Darin stehen Namen. Sie bleibt sieben Tage abrufbar oder bis zur nächsten.

Will eine beschäftigte Person wissen, was über sie gespeichert ist, öffnet die Leitung bei ihr **Stammdaten und Datenschutz** und wählt **Auskunft (Art. 15)**.

## 9. Aufräumen und mitnehmen

**Einstellungen → Aufbewahrung** schlägt vor, was gelöscht werden kann, und nennt die Regel. Gelöscht wird erst, wenn Du es bestätigst. Voreingestellt sind 36 Monate, das ist ein Vorschlag und keine gesetzliche Frist.

**Einstellungen → Gesamtexport** gibt Dir alle Daten und Dateien als ZIP.

## 10. Mit einem KI-Assistenten

Der Zugriff ist aus. Die Leitung kann ihn unter **Einstellungen → Betrieb** einschalten. Was ein Assistent dann liest, geht an seinen Anbieter, auch Namen. Er liest, plant Unterweisungen und legt Aufgaben an. Durchführen, Nachweise ablegen und freigeben kann er nicht. So verbindest Du ihn: [agents.md](agents.md).

## 11. Wenn die App Nein sagt

| Meldung | Was dahintersteckt | Was Du tust |
|---|---|---|
| „Die Liste ist zu groß.“ | Mehr als 5 MB, 2.000 Zeilen oder 100 Spalten | Auf mehrere Dateien aufteilen |
| „Diese Tabelle lässt sich nicht öffnen.“ | Sie hat ein Passwort oder das alte Format XLS | Ohne Passwort als XLSX speichern |
| „Es sind noch Fragen offen.“ | Bei einem Namen ist unklar, ob es dieselbe Person ist | Jede Frage in der Vorschau beantworten |
| „Die Vorschau ist nicht mehr aktuell.“ | Inzwischen hat jemand etwas eingetragen | Seite neu laden und noch einmal prüfen |
| „Mit dieser Liste wurde schon weitergearbeitet.“ | Auf den Einträgen baut etwas auf | Einzelne Einträge von Hand berichtigen |
| „Diese Art von Datei geht hier nicht.“ | Zum Beispiel ein HEIC-Foto oder ein Word-Dokument | Als PDF, JPEG oder PNG ablegen |
| „Hier sind höchstens zwölf Monate erlaubt.“ | Die Verordnung verlangt diese Unterweisung mindestens einmal im Jahr | Zwölf Monate oder weniger eintragen |
| „Das ist nur ein Mustertext.“ | Dein Unfallversicherungsträger hat ihn vielleicht noch nicht in Kraft gesetzt | Dort nachsehen und eintragen, seit wann er gilt |
| „Zu diesem Eintrag ist ein Nachweis abgelegt.“ | Mit Nachweis lässt sich der Eintrag nicht ändern | Erst den Nachweis abnehmen, dann berichtigen |
| „An diesem Gerät ist noch ein Mangel offen.“ | Du willst das Gerät ausmustern | Dazuschreiben, was mit dem Mangel ist |
| „Zu einer Gefährdung mit Handlungsbedarf fehlt die Maßnahme.“ | Ohne Maßnahme keine Freigabe | Maßnahme anlegen |
| „Diese Fassung ist freigegeben und bleibt, wie sie ist.“ | Freigegebenes ändert sich nicht mehr | Neue Fassung beginnen |
| „Der Zugriff für Agenten ist ausgeschaltet.“ | Ein Assistent hat angefragt | Die Leitung entscheidet unter **Einstellungen → Betrieb** |
| „Dafür fehlt Dir die Berechtigung.“ | Deine Rolle darf das nicht | Die Leitung fragen |
| „Jemand hat das inzwischen geändert.“ | Zwei Personen waren am selben Eintrag | Neu laden und die Änderung noch einmal machen |
| „In der Demo ist das gesperrt.“ | Hochladen, Zugänge und Schlüssel sind dort aus | Dafür brauchst Du eine eigene Installation |

Eine Datei darf höchstens 20 MB haben, eine Mappe höchstens 300 Dateien und 150 MB. Nach fünf falschen Passwörtern ist die Anmeldung gesperrt: erst eine Minute, dann jedes Mal doppelt so lange, höchstens eine Stunde.

## 12. Die Wörter der App

| Wort | Bedeutung | Name in API und MCP |
|---|---|---|
| **Unterweisung** | Jemand erklärt, wie die Arbeit sicher geht. Mit Tag, Inhalt und Teilnehmenden | `instructions` |
| **Thema** | Eine Unterweisung oder ein Kurs, der sich wiederholt | `topics` |
| **Tätigkeit** | Eine Arbeit im Betrieb, die ihre Themen mitbringt | `activities` |
| **Frist** | Wie oft etwas dran ist, mit Quelle | `intervals` |
| **Nachweis** | Das Papier dazu: Liste, Bericht oder Bescheinigung | `proof` |
| **Mangel** | Was bei einer Prüfung gefunden wurde | `defect` |
| **Beurteilung** | Welche Gefährdungen es gibt und was dagegen getan wird | `assessments` |
| **Maßnahme** | Was zu tun ist, mit Person und Tag | `measures` |
| **Unfallversicherungsträger** | Die Berufsgenossenschaft oder Unfallkasse | `insurer` |
| **Betreuung** | Wer Euch als Betriebsarzt und Fachkraft unterstützt | `care-events`, `appointments` |
| **Mappe** | Ein PDF mit allem zum Vorzeigen | `folder` |

## 13. Was OpenArbeitsschutz nicht macht

- Es sagt nicht, ob Dein Betrieb seine Pflichten einhält, und berät nicht rechtlich.
- Es ersetzt weder Betriebsarzt noch Fachkraft für Arbeitssicherheit.
- Es bringt keine fertigen Gefährdungen, Unterweisungstexte oder Betriebsanweisungen mit.
- Es hat kein Gefahrstoffverzeichnis, keine Vorsorgekartei, kein Verbandbuch und keine Unfallanzeige.
- Niemand unterschreibt am Bildschirm, und Beschäftigte haben keinen Zugang.
- Atteste, Krankmeldungen, Befunde und Angaben zu einer Schwangerschaft gehören nicht hinein, auch nicht als Datei oder Notiz. Es gibt dafür kein Feld, und das ist Absicht.
- Über 20 Beschäftigten beginnen weitere Pflichten, die diese Version nicht führt.

## Etwas fehlt oder ist unklar?

Nutz den Knopf **Feedback** in der App, wenn Deine Installation ihn hat, oder schreib ein [Issue](https://github.com/krautdawg/openarbeitsschutz/issues/new/choose), bitte ohne echte Namen.
