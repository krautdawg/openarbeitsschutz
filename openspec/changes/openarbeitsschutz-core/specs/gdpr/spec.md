## MODIFIED Requirements

### Requirement: Anonymisierung
Das System MUSS (SHALL) eine Person anonymisieren, indem Name, Anschrift, Kontaktdaten, Geburtsdatum, eigene Felder, Einwilligungen, Aufgaben, Tätigkeiten, zugeordnete Themen und Beschäftigungszeiten gelöscht oder ersetzt werden; der Personendatensatz behält eine opake ID, und Dateien innerhalb ihrer Aufbewahrungsfrist bleiben bis zu deren Ende. Unter Löschsperre, während der Beschäftigung, bei laufender Benennung, offener Maßnahme oder Nachweisen innerhalb der Aufbewahrung MUSS die Anonymisierung gesperrt sein und den Grund mit Tag nennen. Die Antwort MUSS sagen, auf welchen Belegen der Name noch steht.

#### Scenario: Durch Löschsperre blockiert
- **WHEN** ein Admin eine Person unter Löschsperre anonymisiert
- **THEN** lehnt das System ab und nennt die Sperre

#### Scenario: Noch beschäftigt
- **WHEN** ein Admin eine Person ohne Austrittstag anonymisiert
- **THEN** lehnt das System ab und nennt die laufende Beschäftigung

#### Scenario: Anonymisierte Person
- **WHEN** eine Person ohne Sperre anonymisiert wird
- **THEN** zeigt ihr Datensatz keine personenbezogenen Daten mehr, und das Audit-Protokoll enthält das Ereignis ohne ihren Namen
