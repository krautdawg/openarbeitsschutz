## ADDED Requirements

### Requirement: Eine Liste in vier Gruppen
Das System MUSS (SHALL) Unterweisungen, Bescheinigungen, Prüfungen, Betreuung, Beurteilungen und Maßnahmen in einer Liste zeigen: jetzt, zu klären, demnächst, abgelegt. Jede Zeile MUSS Gegenstand, Tag, Herkunft der Frist und einen nächsten Schritt nennen.

#### Scenario: Beispielbetrieb
- **WHEN** die Liste der Tischlerei Beispielholz am 15.03.2027 geöffnet wird
- **THEN** stehen dort 6 Einträge jetzt, 4 zu klären, 4 demnächst und 3 abgelegt

### Requirement: Nur lesbare Bereiche
Das System MUSS (SHALL) nur Zeilen aus Bereichen zeigen, die die Rolle lesen darf.

#### Scenario: Fachkraft von außen
- **WHEN** eine Rolle nur den Bereich Betrieb und Beurteilung lesen darf
- **THEN** enthält ihre Liste keine Unterweisung und keinen Namen daraus

### Requirement: Lücken
Das System MUSS (SHALL) nennen, was zum Betrieb nicht eingetragen ist, mit Quelle und als Tatsache, und DARF daraus KEINE Pflicht oder Befreiung ableiten.

#### Scenario: Kein Ersthelfer eingetragen
- **WHEN** keine laufende Benennung als Ersthelfer besteht
- **THEN** steht dort „Nicht eingetragen: Ersthelfer“ mit Quelle

#### Scenario: Gerät ohne Prüfung
- **WHEN** zu einem Gerät in Betrieb keine Prüfung angelegt ist
- **THEN** nennen die Lücken das Gerät, und in den Fälligkeiten steht es nicht als erledigt

### Requirement: Wochenmail ohne Namen
Das System MUSS (SHALL) je Woche höchstens eine Mail, in der Regel montags, an die ein bis zwei festgelegten Zugänge senden, nur mit Zahlen und einem Link, und keine senden, wenn nichts offen ist.

#### Scenario: Inhalt der Mail
- **WHEN** die Wochenmail des Beispielbetriebs erzeugt wird
- **THEN** enthält sie die Zahlen und den Link, aber keinen Namen, kein Gerät und kein Thema

#### Scenario: Zweiter Lauf
- **WHEN** die Aufgabe in derselben Woche noch einmal läuft
- **THEN** geht keine zweite Mail an dieselbe Person

#### Scenario: Server stand am Montag still
- **WHEN** die Aufgabe in einer Woche erst am Mittwoch läuft
- **THEN** geht die Mail am Mittwoch hinaus
