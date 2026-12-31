## ADDED Requirements

### Requirement: Unterweisung planen
Das System MUSS (SHALL) eine Unterweisung mit Tag, Anlass (erstmals, Wiederholung, besonderer Anlass), Themen und Personen planen und Personen vorschlagen, deren Stand zu diesen Themen offen ist. Ist der geplante Tag vorbei, MUSS sie als „Termin durchführen oder absagen“ in der Liste stehen.

#### Scenario: Vorschlag
- **WHEN** die Allgemeine Unterweisung am 15.03.2027 geplant wird
- **THEN** sind Jörg, Ayla, Ben und Marek vorgeschlagen, Lena nicht

#### Scenario: Termin verstrichen
- **WHEN** eine für den 12.03.2027 geplante Unterweisung am 15.03.2027 nicht durchgeführt ist
- **THEN** steht sie unter „zu klären“, und die Fälligkeit der Personen ist unverändert

### Requirement: Durchführung und Anwesenheit
Das System MUSS (SHALL) Tag, unterweisende Person, Inhalt und Anwesende festhalten. Ein Tag in der Zukunft MUSS abgelehnt werden. Wer fehlte, MUSS offen bleiben und in einen Nachholtermin übernommen werden können.

#### Scenario: Eine Person fehlt
- **WHEN** Jörg bei der Unterweisung am 31.08.2026 als abwesend eingetragen ist
- **THEN** bleibt sein Fälligkeitstag der 10.03.2027

#### Scenario: Gefahrstoffe nicht mündlich
- **WHEN** eine Unterweisung zu Gefahrstoffen ohne „mündlich“ oder ohne Inhalt abgeschlossen wird
- **THEN** lehnt das System ab und nennt das Feld

### Requirement: Liste zum Unterschreiben
Das System MUSS (SHALL) eine eigene Liste als PDF mit Betrieb, Tag, Anlass, unterweisender Person, Themen, Inhalt, einer Zeile je Person und einer für die unterweisende Person drucken und DARF KEINE Unterschrift am Bildschirm anbieten.

#### Scenario: Liste drucken
- **WHEN** jemand die Liste einer geplanten Unterweisung öffnet
- **THEN** enthält sie jede eingeplante Person mit Platz für die Unterschrift

### Requirement: Beleg sperrt den Eintrag
Das System MUSS (SHALL) Tag, Anlass, Themen, Inhalt, unterweisende Person, Personen und Ergebnis sperren, solange ein Beleg hängt. Abnehmen MUSS eine frische Bestätigung und einen Grund verlangen, protokolliert werden und bestätigte Unterschriften löschen.

#### Scenario: Tag nachträglich ändern
- **WHEN** der Tag einer Unterweisung mit Beleg geändert wird
- **THEN** lehnt das System mit `proof-fixed` ab

#### Scenario: Inhalt nachträglich ändern
- **WHEN** der Inhalt einer Unterweisung geändert wird, deren unterschriebene Liste abgelegt ist
- **THEN** lehnt das System mit `proof-fixed` ab, weil die Unterschriften diesen Inhalt bestätigen

#### Scenario: Beleg abnehmen
- **WHEN** der Beleg mit Grund abgenommen wird
- **THEN** sind die Häkchen weg, der Eintrag ist wieder änderbar, und das Protokoll nennt den Grund

### Requirement: Ein Blatt für mehrere Tage
Das System MUSS (SHALL) dieselbe Datei mehreren Unterweisungen zuordnen können und sie erst löschen, wenn kein Eintrag mehr auf sie zeigt.

#### Scenario: Sammelliste
- **WHEN** eine Liste drei Unterweisungen belegt und eine davon gelöscht wird
- **THEN** bleibt die Datei für die beiden anderen erhalten

### Requirement: Bescheinigungen
Das System MUSS (SHALL) Bescheinigungen wie einen Erste-Hilfe-Kurs mit Tag, Anbieter und Datei führen und ohne hinterlegte Frist den Betrieb danach fragen.

#### Scenario: Erste-Hilfe-Kurs ohne Frist
- **WHEN** ein Kurs vom 20.03.2025 eingetragen ist und keine Regel besteht
- **THEN** lautet der Zustand „Frist festlegen“

### Requirement: Austritt
Das System MUSS (SHALL) nach dem Austrittstag keine Fälligkeiten der Person mehr zeigen, ihre Nachweise behalten und den Datensatz archivieren. Wer beschäftigt ist, DARF NICHT archiviert werden können.

#### Scenario: Austritt in der Zukunft
- **WHEN** der Austritt zum 30.04.2027 eingetragen ist
- **THEN** steht ab dem 01.05.2027 „Austritt abschließen“ in der Liste

#### Scenario: Archivieren ohne Austritt
- **WHEN** jemand eine Person ohne Austrittstag archiviert
- **THEN** lehnt das System mit `still-employed` ab
