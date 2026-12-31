## ADDED Requirements

### Requirement: Agenten ab Werk aus
Das System MUSS (SHALL) Agenten und API-Schlüsseln den Zugriff auf Fachdaten und Personen verweigern, bis eine Person mit Schreibrecht auf Einstellungen ihn mit frischer Bestätigung einschaltet und dabei liest, dass gelesene Daten an den Anbieter des Agenten gehen.

#### Scenario: Neuer Betrieb
- **WHEN** ein Agent in einem neuen Betrieb die Liste abfragt
- **THEN** erhält er 403 `agents-disabled`

### Requirement: Agenten planen nur
Das System MUSS (SHALL) Agenten höchstens geplante Unterweisungen und Aufgaben anlegen und ändern lassen. Durchführung, Belege, Unterschriften, Mängel, Freigaben, Wirksamkeit, Fristen, Übernahme, Löschung und Mappe MÜSSEN einer Person vorbehalten sein.

#### Scenario: Agent schließt eine Unterweisung ab
- **WHEN** ein Agent eine Unterweisung als durchgeführt meldet
- **THEN** erhält er 403 `person-required`, und nichts ändert sich

### Requirement: Was Agenten nie lesen
Das System DARF Agenten KEINE (SHALL NOT) Geburtsdaten, Dateien, PDFs, Zeilen einer Übernahme und keine Mappe geben.

#### Scenario: Beschäftigte lesen
- **WHEN** ein zugelassener Agent Ben abfragt
- **THEN** enthält die Antwort den Fälligkeitstag, aber kein Geburtsdatum
