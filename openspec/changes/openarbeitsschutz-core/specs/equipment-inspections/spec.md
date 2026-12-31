## ADDED Requirements

### Requirement: Geräte mit mehreren Prüfungen
Das System MUSS (SHALL) Geräte mit Nummer, Bezeichnung, Ort als Text und Stückzahl führen und je Gerät mehrere Prüfungen mit eigener Frist zulassen. Ohne Frist MUSS es „Frist festlegen“ zeigen und darf keine vorschlagen, die es nicht mit Quelle belegen kann.

#### Scenario: Kompressor ohne Frist
- **WHEN** für den Kompressor eine Prüfung vom 02.02.2026 ohne Frist eingetragen ist
- **THEN** lautet der Zustand „Frist festlegen“, und es wird kein Tag genannt

### Requirement: Prüfung festhalten
Das System MUSS (SHALL) Tag oder Monat, Umfang, Ergebnis, prüfende Person und Bericht führen und die Unterschrift oder elektronische Signatur nur an einem abgelegten Bericht bestätigen lassen. Nennt der Bericht den nächsten Prüftermin, MUSS er erfassbar sein; es gilt der frühere der beiden Tage.

#### Scenario: Prüfung ohne Bericht
- **WHEN** eine Prüfung ohne Datei eingetragen wird
- **THEN** zählt ihr Tag für die Fälligkeit, und der Zustand ist nicht „Nachweis abgelegt“

#### Scenario: Verspätete Prüfung mit genanntem Termin
- **WHEN** ein Kran im Januar fällig war, am 20.03.2027 geprüft wurde, die Frist 12 Monate beträgt und der Bericht Januar 2028 nennt
- **THEN** ist die nächste Prüfung am 31.01.2028 fällig und nicht am 20.03.2028

#### Scenario: Bericht ausgetauscht
- **WHEN** jemand an einer Prüfung mit Bericht eine andere Datei ablegen will
- **THEN** lehnt das System mit `proof-fixed` ab, bis der alte Bericht mit Grund entfernt ist

### Requirement: Prüffälligkeit nach § 14 Abs. 5 BetrSichV
Für Geräte, die als überwachungsbedürftig oder als Arbeitsmittel nach Anhang 3 BetrSichV gekennzeichnet sind, MUSS (SHALL) das System die nächste Frist ab dem alten Fälligkeitstag rechnen, bei einer Prüfung davor ab dem Tag der Prüfung.

#### Scenario: Zu spät geprüft
- **WHEN** ein Kran mit 12 Monaten Frist am 10.01.2026 und danach erst am 09.03.2027 geprüft wurde
- **THEN** ist die nächste Prüfung am 10.01.2028 fällig

### Requirement: Offener Mangel
Das System MUSS (SHALL) einen Mangel so lange vor jeder Fälligkeit zeigen, bis eine Person ihn mit Tag und Vermerk schließt; eine neue Prüfung DARF ihn NICHT von selbst schließen.

#### Scenario: Neue Prüfung ohne Mangel
- **WHEN** der Gabelstapler mit offenem Mangel vom 22.11.2026 am 15.03.2027 ohne Mangel geprüft wird
- **THEN** lautet der Zustand weiter „Mangel offen“

### Requirement: Außer Betrieb
Das System MUSS (SHALL) ein ausgemustertes Gerät aus den Fälligkeiten nehmen und seine Nachweise bis zur bestätigten Löschung behalten.

#### Scenario: Ausmustern mit offenem Mangel
- **WHEN** ein Gerät mit offenem Mangel ausgemustert wird
- **THEN** verlangt das System einen Vermerk zum Mangel
