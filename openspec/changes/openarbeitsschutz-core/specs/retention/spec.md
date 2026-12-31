## ADDED Requirements

### Requirement: Löschvorschläge mit Regel
Das System MUSS (SHALL) Einträge zur Löschung vorschlagen, wenn ihre Frist um ist, und je Vorschlag die Regel nennen: Verordnung mit Quelle, Richtwert oder „keine gesetzliche Frist“ mit eigener Einstellung. Der letzte Nachweis einer beschäftigten Person oder eines Geräts in Betrieb DARF NICHT vorgeschlagen werden, ebenso kein offener Mangel und keine offene Maßnahme. Jede Art von Eintrag MUSS eine Regel haben, auch nie durchgeführte Termine und Maßnahmen ohne Beurteilung.

#### Scenario: 36 Monate
- **WHEN** am 15.03.2027 eine erneuerte Unterweisung vom 05.03.2024 und eine vom 10.04.2024 vorliegen
- **THEN** schlägt das System die erste vor und die zweite nicht

#### Scenario: Überwachungsbedürftige Anlage
- **WHEN** ein in Betrieb befindliches Gerät als überwachungsbedürftig oder als Arbeitsmittel nach Anhang 3 BetrSichV gekennzeichnet ist
- **THEN** wird keine seiner Prüfungen vorgeschlagen

### Requirement: Löschung nur durch eine Person
Das System MUSS (SHALL) nur nach Bestätigung durch eine Person mit frischem Nachweis löschen und im Protokoll nur Art und Anzahl festhalten.

#### Scenario: Liste geändert
- **WHEN** sich die Vorschläge seit der Anzeige geändert haben
- **THEN** lehnt das System ab und zeigt die neue Liste

### Requirement: Geburtsdaten in der Aufbewahrung
Das System MUSS (SHALL) Geburtsdaten nur Personen zur Löschung vorschlagen, die Personen ändern und Geburtsdaten sehen dürfen. Ein gelöschtes Geburtsdatum DARF auch im Protokoll NICHT stehen bleiben; dort steht nur, dass es geändert wurde.

#### Scenario: Rolle ohne Schreibrecht auf Personen
- **WHEN** eine Rolle ohne Schreibrecht auf Personen die Vorschläge öffnet oder das Löschen eines Geburtsdatums verlangt
- **THEN** fehlen Geburtsdaten in der Liste, und das Löschen wird abgelehnt

#### Scenario: Protokoll
- **WHEN** ein vorgeschlagenes Geburtsdatum bestätigt gelöscht ist
- **THEN** steht das Datum in keiner Tabelle mehr
