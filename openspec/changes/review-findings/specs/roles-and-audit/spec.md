## ADDED Requirements

### Requirement: Werte im Audit-Protokoll nach Modulrecht
Das System MUSS (SHALL) im Audit-Protokoll Vorher- und Nachher-Werte nur zeigen, wenn die lesende Person das Modul des Eintrags lesen darf, bei Einträgen über eine Person auch das Modul Personen; der Eintrag selbst bleibt sichtbar.

#### Scenario: Nur Audit-Recht
- **WHEN** eine Rolle nur `audit:read` hat und einen Eintrag über eine Person liest
- **THEN** sieht sie Zeit, Akteur und Aktion, aber keine Werte

### Requirement: Eigene Felder mit Werten von Personen
Das System MUSS (SHALL) für das Ändern oder Löschen eines eigenen Feldes, zu dem Werte gespeichert sind, und für das Anlegen oder Setzen eines sensiblen Feldes neben dem Recht auf Einstellungen auch Schreibrecht auf Personen verlangen. Ein sensibles Feld, das eine Rolle nicht sehen darf, MUSS für sie wie ein nicht vorhandenes antworten.

#### Scenario: Nur Einstellungen
- **WHEN** eine Rolle ohne Schreibrecht auf Personen ein sensibles Feld öffnen oder ein Feld mit Werten löschen will
- **THEN** lautet die Antwort 404 beim sensiblen und 403 beim anderen Feld, und alle Werte bleiben
