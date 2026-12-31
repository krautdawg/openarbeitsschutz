## MODIFIED Requirements

### Requirement: Personendatensätze
Das System MUSS (SHALL) Personen der Art natürliche Person (Vor- und Nachname) oder Organisation (Firmenname) mit E-Mail, Telefon und Anschrift führen; Anlegen und Ändern MÜSSEN im Audit-Protokoll stehen und Änderungen in der Personenansicht direkt bearbeitbar sein. Ein Geburtsdatum MUSS nur bei Personen unter 18 angenommen werden. Ein Notizfeld DARF es NICHT geben, damit dort keine Gesundheitsangaben landen.

#### Scenario: Person anlegen
- **WHEN** eine Benutzer:in mit Schreibrecht auf Personen „Neue Person“ mit Vor- und Nachname anlegt
- **THEN** ist die Person in der Liste, ihr Datensatz öffnet sich, und das Audit-Protokoll enthält `person.created`

#### Scenario: Geburtsdatum einer erwachsenen Person
- **WHEN** ein Geburtsdatum eingetragen wird, nach dem die Person 18 oder älter ist
- **THEN** lehnt das System mit `birth-date-adult` ab und sagt, wofür das Datum gebraucht wird
