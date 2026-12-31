## ADDED Requirements

### Requirement: Exporte in der Demo gesperrt
Das System MUSS (SHALL) in der öffentlichen Demo den Gesamtexport und die Auskunft nach Art. 15 ablehnen.

#### Scenario: Gesamtexport in der Demo
- **WHEN** eine Besucher:in der Demo einen Gesamtexport startet
- **THEN** lautet die Antwort 403 `demo`

### Requirement: Exporte füllen die Platte nicht
Das System MUSS (SHALL) je Organisation nur den neuesten Gesamtexport behalten und die Bytes des vorigen sofort löschen; reicht der freie Platz nicht für den Export und eine Reserve, MUSS der Auftrag mit einer verständlichen Meldung enden, und der letzte Export bleibt.

#### Scenario: Zweiter Export
- **WHEN** ein Admin nach einem fertigen Export den nächsten erstellt
- **THEN** liegt nur noch der neue auf der Platte, und der alte Link antwortet 404

### Requirement: Viele Briefe halten den Server nicht auf
Das System MUSS (SHALL) Briefe außerhalb des Prozesses erzeugen, der die Anfragen beantwortet: ein Lauf zur Zeit auf dem ganzen Server, höchstens einer je Organisation, mit einer Grenze für Zeit und Speicher.

#### Scenario: Großer Serienbrief
- **WHEN** eine Organisation einen langen Brief an viele Personen erstellt
- **THEN** bekommen alle anderen in dieser Zeit ihre Antworten, und ein zweiter Lauf derselben Organisation wird mit 409 `letters-running` abgelehnt
