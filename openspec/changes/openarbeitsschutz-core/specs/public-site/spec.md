## ADDED Requirements

### Requirement: Landingpage mit Grenzen
Das System MUSS (SHALL) unter `/` auf Deutsch und Englisch sagen, was die App tut und was nicht, dass sie Betriebsarzt und Fachkraft für Arbeitssicherheit nicht ersetzt, für welche Unfallversicherungsträger Werte hinterlegt sind und dass kostenlose Werkzeuge der Träger für die Beurteilung eine gute Wahl sind.

#### Scenario: Kein gehostetes Angebot
- **WHEN** `HOSTED_SIGNUP_URL` nicht gesetzt ist
- **THEN** zeigt die Seite keinen Preis und keine Anmeldung

### Requirement: Verbotene Wörter
Das System DARF NICHT (SHALL NOT) in App, Papieren, Mails und Landingpage Wörter verwenden, die Rechtssicherheit, Prüfung oder Anerkennung behaupten; die Liste steht in design.md Abschnitt 6 und MUSS getestet sein.

#### Scenario: Test der Texte
- **WHEN** ein Text „rechtssicher“ enthält
- **THEN** schlägt der Test fehl

### Requirement: Demo zum Ausprobieren
Das System MUSS (SHALL) eine Demo mit erfundenen Daten bieten, deren Tage ab dem Rücksetztag gerechnet sind, und den Weg vom Foto zum abgelegten Nachweis ohne Upload spielbar machen.

#### Scenario: Beispielblatt
- **WHEN** jemand in der Demo „Beispielblatt verwenden“ wählt
- **THEN** hängt eine erfundene unterschriebene Liste am Eintrag, und die Unterschrift lässt sich bestätigen
