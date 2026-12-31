## MODIFIED Requirements

### Requirement: Gruppierte Navigation mit Zahlen offener Arbeit
Das System MUSS (SHALL) in der Leiste die Übersicht zeigen, dann die Gruppe „Arbeitsschutz“ (Beschäftigte, Unterweisungen, Geräte, Beurteilung, Mappe), dann die Gruppe „Büro“ (Aufgaben, Dokumente, Kommunikation) und Einstellungen am Fuß. Einträge mit offener Arbeit MÜSSEN die Zahl am rechten Rand zeigen. Die Zahlen MÜSSEN aus einem Endpunkt kommen, `GET /api/v1/overview/counts`, der für Module ohne Leserecht `null` liefert.

#### Scenario: Zahlen folgen den Rechten
- **WHEN** ein Zugang ohne Recht auf Nachweise die Zahlen lädt
- **THEN** sind die Zahlen der Nachweise `null`, und Unterweisungen und Geräte fehlen in der Leiste

### Requirement: Untere Leiste auf Telefonen
Das System MUSS (SHALL) unter 861 px statt der Seitenleiste eine untere Leiste mit Übersicht, Beschäftigte, Unterweisungen und Mehr zeigen; Mehr öffnet ein Panel mit allen übrigen Einträgen, sodass jede Route der Leiste erreichbar bleibt.

#### Scenario: Dokumente auf dem Telefon
- **WHEN** eine Person auf einem 390 px breiten Bildschirm „Mehr“ tippt
- **THEN** listet ein Panel unter anderem Geräte, Beurteilung, Mappe, Aufgaben, Dokumente und Einstellungen

### Requirement: Übersicht als Liste offener Arbeit
Das System MUSS (SHALL) die Übersicht mit der Fristenliste beginnen, deren Zeilen den Stand mit Wort und Form zeigen, danach die Lücken, die eigenen offenen Aufgaben und die verbleibenden Einrichtungsschritte zeigen, jeweils mit einem Link dorthin, wo es erledigt wird. Wartet nichts, MUSS die Liste das sagen.

#### Scenario: Einrichtung offen
- **WHEN** der erste Admin direkt nach der Ersteinrichtung die Übersicht öffnet
- **THEN** zeigt sie „Einrichtung“ mit dem nächsten offenen Schritt und die Schritte Betrieb, Beschäftigte, Fristen, Beurteilung und Wochenmail
