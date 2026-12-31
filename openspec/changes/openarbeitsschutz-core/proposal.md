## Why

Ein Betrieb mit wenigen Beschäftigten muss unterweisen, prüfen lassen, beurteilen und das belegen können. Meist liegt das in einem Ordner, in Excel oder nirgends. Die kostenlosen Werkzeuge der Unfallversicherungsträger sind beim Finden von Gefährdungen besser als wir. Was in den geprüften Werkzeugen der Träger fehlte: ein Stand je Person **und** je Gerät, an dem der Nachweis selbst hängt, über Branchen hinweg.

Version 1 gibt ein prüfbares Versprechen: Zu jeder Person und jedem Gerät ist zu sehen, welcher Nachweis abgelegt ist, welcher fehlt und wann der nächste fällig ist. Als abgelegt gilt ein Eintrag nur mit Datum und Beleg. Fehlt etwas, sagt die App das und rät nicht.

**Der Fall ist schwach bis mittel.** GBUPilot bewirbt fast denselben Umfang und ist derzeit kostenlos; niemand hat die App von innen gesehen. Belegt sind als eigener Unterschied nur offener Quellcode, Selbstbetrieb und volle Mitnahme der Daten. Gespräche mit Betrieben gab es keine. Ob gebaut, verkleinert oder gestoppt wird, entscheidet Tim.

Grundlagen: `legal.md`, `product.md` und `competition/feature-matrix.md` im Suite-Ordner `research/openarbeitsschutz/`. „OpenArbeitsschutz“ ist ein Arbeitsname.

## What Changes

- **Betrieb und Fristenregeln:** Unfallversicherungsträger, Betreuung mit Beleg, benannte Personen, Tätigkeiten, Themen. Jede Frist zeigt, wer sie setzt (Verordnung, Träger, Richtwert, Betrieb), Quelle und Beginn. Werte eines Trägers gibt es nur für VBG, BGN und BGW, weil nur deren Vorschriften gelesen wurden; für alle anderen trägt der Betrieb sie ein.
- **Beschäftigte und Unterweisungen:** Gruppe und Themen auf einmal, Liste drucken, von Hand unterschreiben, fotografieren. Wer fehlte, bleibt offen. Bescheinigungen wie der Erste-Hilfe-Kurs laufen über denselben Weg.
- **Geräte und Prüfungen:** mehrere Prüfungen je Gerät, Frist vom Betrieb mit Begründung, Bericht, offener Mangel vor jedem Datum.
- **Beurteilung und Maßnahmen:** Ergebnis aus einem anderen Werkzeug ablegen oder ein leeres eigenes Formular ausfüllen; Freigabe friert die Fassung ein; Maßnahmen mit Person und Termin, Wirksamkeit als eigene Prüfung; Ergebnis zum Mutterschutz je Tätigkeit.
- **Was ansteht:** eine berechnete Liste, eine Wochenmail nur mit Zahlen, eine Mappe als ein PDF mit ehrlicher Lückenliste.
- **Übernahme und Aufbewahrung:** Beschäftigte und Geräte aus CSV oder XLSX mit Rücknahme; Löschvorschläge, die eine Person bestätigt.
- **Agenten:** MCP-Zugriff ab Werk aus; eingeschaltet lesen Agenten und planen Unterweisungen.
- **BREAKING:** eingebaute Rollen heißen Leitung, Erfassung und Lesezugriff und erhalten neue Rechte; Notizfeld und Dateien an der Person entfallen; Navigation und Übersicht des Chassis werden ersetzt.

### Nicht in dieser Änderung

Verbandbuch, Unfälle, Vorsorgekartei und Gefahrstoffverzeichnis (die App nennt nur den Ort, an dem sie geführt werden), Gefährdungskataloge, fertige Unterweisungen und Betriebsanweisungen, KI-Beurteilungen, E-Learning, Unterschrift am Bildschirm, Zugänge für alle Beschäftigten, Unfallanzeige, Einsatzzeiten der Betreuung, Sicherheitsbeauftragte und Arbeitsschutzausschuss, Mutterschutz einzelner Personen, mehrere Standorte mit eigenem Stand, mehrere Betriebe je Konto, Import aus dem BGN-Planer, QR-Etiketten, Kalender-Abo, Offline-Modus, Österreich und Schweiz, jede Aussage über die Erfüllung von Pflichten.

### Gehosteter Betrieb

Er entsteht getrennt. Preis: 144 € netto je Betrieb und Jahr (Entscheidung vom 30.12.2026). Die Landingpage zeigt ihn nur mit `HOSTED_SIGNUP_URL`.

## Capabilities

### New Capabilities

- `business-rules`: Betrieb, Betreuung, Tätigkeiten, Themen, Fristen mit Quelle, anderswo geführte Unterlagen
- `proof-status`: Stand je Person und Gerät, Reihenfolge der Zustände, Regel für Belege
- `instructions`: Unterweisung einer Gruppe, Liste, Unterschriften, Bescheinigungen
- `equipment-inspections`: Geräte, Prüfungen, Mängel
- `assessments-measures`: Beurteilung, eingefrorene Fassung, Maßnahmen, Wirksamkeit
- `due-list`: Liste und Wochenmail
- `inspection-folder`: Mappe als PDF
- `list-import`: Übernahme aus Tabellen
- `retention`: Löschvorschläge und bestätigte Löschung
- `safety-agents`: Grenzen für Agenten und API-Schlüssel
- `public-site`: Landingpage, Demo, Wortwahl

### Modified Capabilities

- `platform`: Navigation, untere Leiste, Übersicht
- `roles-and-audit`: Module `workplace` und `records`, neue Rollennamen
- `persons`: Geburtsdatum nur unter 18, kein Notizfeld
- `documents`: keine Dateien an der Person
- `gdpr`: Sperrgründe und Umfang der Anonymisierung

## Impact

- **Modulrechte:** `workplace` (Betrieb, Fristen, Beurteilungen, Maßnahmen) und `records` (Unterweisungen, Bescheinigungen, Geräte, Prüfungen). Freigabe einer Beurteilung, Abnehmen eines Belegs, Rücknahme einer Übernahme, Löschung, Mappe und Agentenschalter verlangen eine frische Bestätigung.
- **Audit-Ereignisse:** `business.*`, `care_event.*`, `appointment.*`, `elsewhere.*`, `activity.*`, `topic.*`, `interval.added`, `employee.*`, `instruction.*`, `proof.*`, `equipment.*`, `inspection_plan.*`, `inspection.*`, `defect.closed`, `assessment.*`, `measure.*`, `import.*`, `folder.created`, `folder.downloaded`, `retention.deleted` (nur Zahlen), `agents.switched`.
- **DSGVO:** Neue personenbezogene Daten: Beschäftigungszeitraum, Tätigkeiten, Unterweisungen mit Unterschriftenliste, Bescheinigungen, Benennungen, Zuständigkeit für Maßnahmen, Geburtsdatum unter 18. Alle stehen im Auskunftsexport und werden bei der Anonymisierung gelöscht oder ersetzt. **Keine Gesundheitsdaten:** keine Befunde, keine Vorsorge, keine Verletzungen, keine Schwangerschaft; das Ergebnis zum Mutterschutz gehört zur Tätigkeit, nie zu einer Person.
- **Code:** Migrationen `1000` bis `1002` (liegen in `migrations/` dieser Änderung), `src/server/safety`, `src/server/routes/safety`, `src/shared/safety`, `src/web/pages/safety`, Landingpage, Demo, Plugin.
- **Abhängigkeiten:** kein neues Paket außer der Schrift, die `DESIGN.md` festlegt. `pdf-lib` und `pdfkit` bringt das Chassis mit.
