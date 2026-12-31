## ADDED Requirements

### Requirement: Angaben zum Betrieb
Das System MUSS (SHALL) Unfallversicherungsträger, gewichtete Beschäftigtenzahl im Jahresdurchschnitt, Zahl der üblicherweise Anwesenden, Betriebsrat und Betreuungsmodell führen und bei beiden Zahlen nennen, für welche Regel sie zählen. Über 20 Beschäftigten MUSS es sagen, dass weitere Pflichten beginnen, die Version 1 nicht führt, ohne eine davon zuzusprechen oder auszuschließen.

#### Scenario: Mehr als 20 Beschäftigte
- **WHEN** der Betrieb 24 gewichtete Beschäftigte einträgt
- **THEN** speichert das System die Zahl, sperrt nichts und zeigt den Hinweis auf weitere Pflichten

### Requirement: Fristen mit Herkunft und Beginn
Das System MUSS (SHALL) jede Frist als Regel mit Beginn, Zahl der Monate oder „einmalig“ und Herkunft führen: Verordnung, Unfallversicherungsträger, Richtwert oder eigene Entscheidung. Fremde Regeln MÜSSEN eine Quelle, eigene eine Begründung tragen. Es gilt die Regel mit dem jüngsten Beginn bis heute; frühere Regeln DÜRFEN NICHT geändert werden.

#### Scenario: Regel ab einem späteren Tag
- **WHEN** am 15.03.2027 für den Erste-Hilfe-Kurs 36 Monate ab 01.04.2027 eingetragen werden
- **THEN** bleibt die Fälligkeit bis 31.03.2027 unverändert, und die Seite zeigt die kommende Regel

#### Scenario: Vorschau
- **WHEN** die Regel 36 Monate ab heute als Vorschau angefragt wird
- **THEN** nennt das System genau die Einträge, deren Fälligkeit sich ändert, mit altem und neuem Tag, und speichert nichts

### Requirement: Höchstfrist einer Verordnung
Das System MUSS (SHALL) für Themen nach § 6 ArbStättV, § 12 BetrSichV und § 14 GefStoffV höchstens zwölf Monate zulassen und „einmalig“ ablehnen, auch wenn eine Vorschrift des Unfallversicherungsträgers mehr erlaubt.

#### Scenario: 13 Monate
- **WHEN** für die Allgemeine Unterweisung 13 Monate eingetragen werden
- **THEN** lehnt das System mit `interval-above-statute` ab und nennt die Verordnung

### Requirement: Werte nur vom eigenen Unfallversicherungsträger
Das System MUSS (SHALL) Werte eines Unfallversicherungsträgers nur mit dessen Namen, Fassung und Lesetag anbieten und sie nie als allgemein gültig darstellen. Hinterlegt sind VBG, BGN und BGW; für alle anderen MUSS es sagen, dass keine Werte hinterlegt sind. Wechselt der Betrieb den Träger, MÜSSEN übernommene Werte des alten als Lücke erscheinen.

#### Scenario: Träger ohne hinterlegte Werte
- **WHEN** ein Betrieb einen anderen Unfallversicherungsträger wählt
- **THEN** bietet das System keine Trägerwerte an, sagt das und lässt eine eigene Regel mit Begründung oder Quelle zu

#### Scenario: Mustertext
- **WHEN** jemand den Wert aus dem Mustertext vom Dezember 2026 wählt
- **THEN** verlangt das System den Tag, ab dem der eigene Träger ihn erlassen hat

#### Scenario: Träger gewechselt
- **WHEN** ein Betrieb mit einem Wert der BGN zur VBG wechselt
- **THEN** gilt der Wert weiter, und die Lücken nennen ihn als Wert eines anderen Trägers

### Requirement: Tätigkeiten und Themen
Das System MUSS (SHALL) Tätigkeiten und Themen führen; ein Thema gilt für alle Beschäftigten, für Tätigkeiten oder für einzelne Personen. Art und Verordnung eines Themas DÜRFEN sich nach dem Anlegen NICHT ändern. Für Unternehmer:innen gelten nur ihnen zugeordnete Themen.

#### Scenario: Thema an einer Tätigkeit
- **WHEN** der Tätigkeit Geselle das Thema Gefahrstoffe zugeordnet wird
- **THEN** erscheint es bei jeder Person mit dieser Tätigkeit ohne weiteren Eintrag als „nicht eingetragen“

### Requirement: Mutterschutz je Tätigkeit
Das System MUSS (SHALL) das Ergebnis der Beurteilung nach § 10 Abs. 1 MuSchG je Tätigkeit führen (keine Maßnahmen, Anpassung, nicht möglich) und DARF es NICHT mit einer Person verbinden. Bei fehlender Angabe MUSS es auf mögliche Ausnahmen durch veröffentlichte Regeln hinweisen.

#### Scenario: Kein Ergebnis
- **WHEN** eine Tätigkeit kein Ergebnis hat
- **THEN** steht sie als „nicht eingetragen“ in den Lücken, mit Quelle und ohne Aussage über eine Person

### Requirement: Betreuung und benannte Personen
Das System MUSS (SHALL) Unterstützung bei der Beurteilung und Betriebsbegehung mit Tag, Stelle und Bericht führen sowie Betriebsarzt, Fachkraft für Arbeitssicherheit, Ersthelfer, Brandschutzhelfer und übertragene Pflichten mit Beginn, Ende und Form, übertragene Pflichten auch mit Verantwortungsbereich und Befugnissen.

#### Scenario: Nächste Unterstützung
- **WHEN** die letzte Unterstützung am 10.06.2024 war und 36 Monate festgelegt sind
- **THEN** ist die nächste am 10.06.2027 fällig

### Requirement: Anderswo geführte Unterlagen
Das System MUSS (SHALL) für Verbandbuch, Unfallunterlagen, Vorsorgekartei, Gefahrstoffverzeichnis und Betriebsanweisungen nur den Ort führen und DARF deren Inhalte NICHT aufnehmen.

#### Scenario: Kein Ort eingetragen
- **WHEN** zum Verbandbuch kein Ort steht
- **THEN** erscheint „Nicht eingetragen: Ort des Verbandbuchs“ in den Lücken und in der Mappe
