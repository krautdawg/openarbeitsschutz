## ADDED Requirements

### Requirement: Mappe als ein PDF
Das System MUSS (SHALL) aus den Einträgen ein PDF mit Betrieb, Tag und „Seite x von y“ auf jeder Seite erzeugen, jede abgelegte Datei einmal anhängen und Dateien, die sich nicht einbetten lassen, namentlich nennen.

#### Scenario: Gemeinsame Liste
- **WHEN** eine Liste drei Unterweisungen belegt
- **THEN** steht sie einmal im Anhang, und alle drei Einträge verweisen auf sie

#### Scenario: Word-Datei
- **WHEN** eine Beurteilung als DOCX abgelegt ist
- **THEN** nennt die Mappe sie als nicht eingebettet

#### Scenario: Datei, die beim Öffnen den Speicher füllt
- **WHEN** eine kleine PDF-Datei entpackt größer ist, als der Server verträgt
- **THEN** nennt die Mappe sie als nicht eingebettet, und alles andere läuft weiter

### Requirement: Lücken gehören in die Mappe
Das System MUSS (SHALL) den Abschnitt „Was in dieser Mappe fehlt“ immer aufnehmen und DARF weder Vollständigkeit noch Rechtskonformität behaupten.

#### Scenario: Abschnitte abwählen
- **WHEN** jemand Abschnitte abwählt
- **THEN** lässt sich der Abschnitt über Fehlendes nicht abwählen

### Requirement: Herausgabe durch eine Person
Das System MUSS (SHALL) vor dem Erstellen Abschnitte, Personen und Dateien zeigen, eine frische Bestätigung und Leserecht auf beide Bereiche verlangen, jeden Abruf protokollieren und die Mappe nach sieben Tagen löschen, die vorige sofort, wenn eine neue fertig ist. Geburtsdaten DÜRFEN NICHT enthalten sein.

#### Scenario: Agent fragt die Mappe an
- **WHEN** ein Agent die Mappe erstellen oder abrufen will
- **THEN** lehnt das System ab

#### Scenario: Neue Mappe
- **WHEN** nach einer fertigen Mappe die nächste fertig wird
- **THEN** liegt nur noch die neue auf der Platte
