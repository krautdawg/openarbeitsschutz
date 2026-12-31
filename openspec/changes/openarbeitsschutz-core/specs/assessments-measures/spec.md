## ADDED Requirements

### Requirement: Zwei Wege zur Beurteilung
Das System MUSS (SHALL) eine Beurteilung als Datei aus einem anderen Werkzeug oder als eigenes Formular nach den sechs Gefährdungsquellen des § 5 Abs. 3 ArbSchG führen. Es DARF KEINE Gefährdungen vorschlagen und MUSS sagen, dass Fachkunde und die Betreuung durch Betriebsarzt und Fachkraft nötig sind.

#### Scenario: Datei aus einem anderen Werkzeug
- **WHEN** jemand das PDF eines anderen Werkzeugs mit Tag und beurteilender Person ablegt
- **THEN** bleibt die Datei unverändert und ist an die Tätigkeiten gebunden

### Requirement: Freigabe friert ein
Das System MUSS (SHALL) eine Fassung nur durch eine Person mit frischer Bestätigung freigeben, danach Text und PDF mit Prüfsumme unveränderlich halten und eine Änderung nur als neue Fassung mit Grund zulassen.

#### Scenario: Handlungsbedarf ohne Maßnahme
- **WHEN** eine Gefährdung mit Handlungsbedarf keine Maßnahme hat
- **THEN** lehnt das System die Freigabe mit `hazard-without-measure` ab und nennt sie

#### Scenario: Neue Fassung
- **WHEN** nach der Freigabe eine neue Fassung angelegt wird
- **THEN** übernimmt sie die Gefährdungen, die Maßnahmen erscheinen nicht doppelt, und die alte Fassung bleibt abrufbar

#### Scenario: Tätigkeit nach der Freigabe zugeordnet
- **WHEN** einer Beurteilung nach der Freigabe eine weitere Tätigkeit zugeordnet wird
- **THEN** bleibt diese Tätigkeit in den Lücken, bis eine Fassung mit ihr freigegeben ist

### Requirement: Maßnahme mit Person und Termin
Das System MUSS (SHALL) jede Maßnahme mit verantwortlicher Person und Termin führen und „erledigt“ und „wirksam“ als zwei Angaben mit eigenem Tag und eigener Person.

#### Scenario: Erledigt, nicht geprüft
- **WHEN** eine Maßnahme am 20.01.2027 erledigt und nicht geprüft ist
- **THEN** steht sie als „Wirksamkeit prüfen“ in der Liste

#### Scenario: Nicht wirksam
- **WHEN** die Prüfung „nicht wirksam“ ergibt
- **THEN** verlangt das System eine Notiz und zeigt „neue Maßnahme nötig“, bis eine andere Maßnahme sie als Nachfolgerin ablöst

### Requirement: Überprüfung der Beurteilung
Das System MUSS (SHALL) bei der Freigabe nach dem Tag der nächsten Überprüfung fragen, keinen gesetzlichen Abstand behaupten und die Beurteilung ab diesem Tag als offen zeigen.

#### Scenario: Tag verstrichen
- **WHEN** der Tag der Überprüfung der 02.03.2027 war und heute der 15.03.2027 ist
- **THEN** steht die Beurteilung als überfällig seit 13 Tagen in der Liste
