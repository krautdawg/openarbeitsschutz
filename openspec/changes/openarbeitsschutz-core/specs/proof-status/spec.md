## ADDED Requirements

### Requirement: Stand wird berechnet
Das System MUSS (SHALL) den Stand jeder Person je Thema und jedes Geräts je Prüfung bei jeder Anzeige aus Eintrag, Beleg und gültiger Regel berechnen und DARF ihn NICHT speichern.

#### Scenario: Ein neuer Tag
- **WHEN** sich nur das Datum vom 14. auf den 15.03.2027 ändert
- **THEN** wechselt eine Unterweisung vom 15.03.2026 mit 12 Monaten von „bald fällig“ auf „heute fällig“

### Requirement: Reihenfolge der Zustände
Das System MUSS (SHALL) genau einen Zustand zeigen, und zwar den ersten zutreffenden: Mangel offen, Frist festlegen, Datum unklar, vor Arbeitsbeginn, nicht eingetragen, überfällig, heute fällig, Unterschrift fehlt, Nachweis fehlt, diesen Monat fällig, bald fällig (30 Tage), Nachweis abgelegt. Ob ein Beleg vorliegt, MUSS daneben stehen.

#### Scenario: Überfällig ohne Beleg
- **WHEN** eine Prüfung überfällig ist und kein Bericht abgelegt ist
- **THEN** lautet der Zustand „überfällig“, daneben steht „Nachweis fehlt“

#### Scenario: Bejaht ohne Datum
- **WHEN** eine übernommene Liste für ein Thema nur „ja“ enthält
- **THEN** lautet der Zustand „Datum unklar“, und das System schätzt keinen Tag

### Requirement: Nur mit Datum und Beleg
Das System MUSS (SHALL) einen Eintrag nur dann als „Nachweis abgelegt“ zeigen, wenn Tag und Datei vorliegen und bei Themen oder Prüfungen mit Unterschrift eine Person die Unterschrift auf der Datei bestätigt hat.

#### Scenario: Foto ohne Häkchen
- **WHEN** zur Unterweisung Gefahrstoffe das Foto der Liste, aber keine Unterschrift bestätigt ist
- **THEN** bleibt der Zustand „Unterschrift fehlt“

#### Scenario: Foto und Häkchen
- **WHEN** die Unterschrift von Ayla bestätigt wird
- **THEN** lautet der Zustand „Nachweis abgelegt“ bis 20.01.2028

### Requirement: Fälligkeit nach Monaten
Das System MUSS (SHALL) die Fälligkeit aus dem letzten Eintrag plus Monaten bilden, bei fehlendem Tag mit dem Monatsletzten. Ist nur der Monat bekannt, gilt der letzte Tag des Fälligkeitsmonats, und die Vorwarnung zählt bis zu dessen erstem Tag.

#### Scenario: Monatsende
- **WHEN** eine Unterweisung vom 31.08.2026 nach 6 Monaten fällig ist
- **THEN** ist der Tag der 28.02.2027

#### Scenario: Nur der Monat
- **WHEN** eine Prüfung im März 2026 mit 12 Monaten eingetragen ist
- **THEN** steht sie im März 2027 als „diesen Monat fällig“ und ab 01.04.2027 als überfällig

#### Scenario: Erster Termin liegt weit voraus
- **WHEN** ein Gerät ohne Eintrag seine erste Prüfung in 40 Tagen hat
- **THEN** steht es nicht in der Liste, und ab 30 Tagen vorher als „erste Prüfung am“ unter „demnächst“

### Requirement: Jugendliche halbjährlich
Das System MUSS (SHALL) Unterweisungen für Personen unter 18 spätestens nach sechs Monaten fällig stellen (§ 29 Abs. 2 JArbSchG), sofern der 18. Geburtstag nach dem Halbjahrestag liegt. Das gilt auch ohne Regel und neben „einmalig“, aber nicht für Bescheinigungen.

#### Scenario: Bleibt minderjährig
- **WHEN** Ben (geboren 12.06.2010) am 31.08.2026 unterwiesen wurde
- **THEN** ist er am 28.02.2027 wieder fällig

#### Scenario: Wird vorher 18
- **WHEN** Lena (geboren 05.02.2009) am selben Tag unterwiesen wurde
- **THEN** ist sie am 31.08.2027 wieder fällig

### Requirement: Keine Aussage über Pflichterfüllung
Das System DARF NICHT (SHALL NOT) behaupten, dass ein Betrieb Vorschriften erfüllt, dass eine Pflicht nicht gilt oder dass eine Beurteilung richtig ist, und MUSS auf Punktzahlen und Prozentwerte verzichten.

#### Scenario: Alles abgelegt
- **WHEN** keine Person und kein Gerät offen ist
- **THEN** sagt die Übersicht, dass aus den eingetragenen Daten nichts ansteht, und nennt die Lücken
