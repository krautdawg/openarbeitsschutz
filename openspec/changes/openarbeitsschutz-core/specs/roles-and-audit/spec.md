## MODIFIED Requirements

### Requirement: Modulberechtigungen und eingebaute Rollen
Das System MUSS (SHALL) je Modul `none`, `read` oder `write` vergeben (Betrieb und Beurteilung, Nachweise, Personen, Kommunikation, Dokumente, Einstellungen, Audit, Exporte, API) und die eingebauten Rollen Leitung, Erfassung und Lesezugriff mitliefern, die nicht bearbeitet, nur kopiert werden können; es gibt keine Platzbegrenzung. Erfassung MUSS Nachweise schreiben und Betrieb und Beurteilung nur lesen können.

#### Scenario: Eingebaute Rolle unveränderlich
- **WHEN** ein Admin die eingebaute Rolle Erfassung bearbeitet
- **THEN** lehnt das System ab und bietet an, sie in eine eigene Rolle zu kopieren

#### Scenario: Erfassung gibt frei
- **WHEN** ein Zugang mit der Rolle Erfassung eine Beurteilung freigibt
- **THEN** lehnt das System ab

### Requirement: Einschränkungen auf Feldebene
Das System MUSS (SHALL) die Felder Geburtsdatum, E-Mail und Telefon sowie sensible eigene Felder je Rolle einschränken, und eingeschränkte Felder MÜSSEN in Oberfläche, API-Antworten, Exporten, E-Mail-Platzhaltern, Suchergebnissen und Audit-Diffs fehlen.

#### Scenario: Lesezugriff sieht kein Geburtsdatum
- **WHEN** eine Benutzer:in mit der Rolle Lesezugriff eine Person öffnet
- **THEN** fehlt das Geburtsdatum in Oberfläche und API-Antwort
