## ADDED Requirements

### Requirement: Übernahme mit Vorschau
Das System MUSS (SHALL) Beschäftigte und Geräte aus CSV und XLSX lesen, Spalten zuordnen lassen und vor dem Schreiben zeigen, was entsteht, welche Fragen offen sind und welche Zellen fehlerhaft sind.

#### Scenario: Beispielliste
- **WHEN** die Beispielliste der Beschäftigten am 15.03.2027 übernommen wird
- **THEN** entstehen 5 Personen, 4 Tätigkeiten und 5 Einträge mit 6 Teilnahmen, und ein „ja“ bleibt „Datum unklar“

### Requirement: Nichts raten
Das System MUSS (SHALL) unlesbare oder zukünftige Tage als Fehler der Zelle melden und gleichnamige Personen zur Entscheidung vorlegen.

#### Scenario: Gleicher Name
- **WHEN** eine Person mit gleichem Vor- und Nachnamen schon besteht
- **THEN** fragt das System, ob es dieselbe ist, und schreibt erst nach der Antwort

### Requirement: Nicht zugeordnete Spalten entfallen
Das System MUSS (SHALL) nicht zugeordnete Spalten verwerfen, bevor es Zeilen speichert, die Datei selbst nicht speichern und Geburtsdaten Erwachsener mit Hinweis weglassen.

#### Scenario: Spalte mit Krankheitstagen
- **WHEN** die Datei eine Spalte „Krankheitstage“ enthält
- **THEN** wird sie nicht vorgeschlagen, und ihr Inhalt steht nach der Übernahme in keiner Tabelle

### Requirement: Rücknahme
Das System MUSS (SHALL) eine Übernahme als Ganzes zurücknehmen, solange nichts an ihr hängt, und sonst den hindernden Eintrag nennen.

#### Scenario: Beleg angehängt
- **WHEN** nach der Übernahme ein Beleg angehängt wurde
- **THEN** lehnt das System die Rücknahme mit `import-used` ab
