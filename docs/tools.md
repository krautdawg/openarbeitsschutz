# Werkzeuge des MCP-Servers · Tools of the MCP server

48 Operationen kann ein KI-Assistent höchstens aufrufen, jede mit den Rechten der Person, die ihn verbunden hat. Was ein Mensch frisch bestätigen muss, lehnt der Server trotzdem ab (`person-required`, `step-up-required`). Bei mehr als 60 sichtbaren Operationen bekommt er stattdessen `search_operations`, `describe_operation` und `call_operation`. Ein- und Ausgaben im Einzelnen: `/api/docs` jeder Installation. Einrichten: [agents.md](agents.md).

An AI assistant can call at most these 48 operations, each with the rights of the person who connected it. Actions a person must confirm afresh are still refused. The descriptions are in German, as the server sends them. Setup: [agents.md](agents.md#english).

Erzeugt mit `npm run docs`, nicht von Hand ändern. Generated, do not edit.

## auth

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getAuthMe` | Das angemeldete Konto mit seinen effektiven Rechten (GET /auth/me) |  |
| `getSettingsOidc` | Einstellungen der Anmeldung über das Organisations-Konto (ohne Geheimnis) (GET /settings/oidc) |  |

## organization

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getOrganization` | Stammdaten der Organisation (ETag für If-Match); braucht settings:read (GET /organization) |  |

## persons

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getPersons` | Personen suchen und auflisten (Name, E-Mail, Ort) (GET /persons) |  |
| `getPersonsId` | Eine Person (ETag für If-Match) (GET /persons/{id}) |  |
| `getCustomFields` | Eigene Felder (sensible nur mit Schreibrecht auf Personen) (GET /custom-fields) |  |
| `getPersonViews` | Gespeicherte Ansichten der Personenliste (eigene und mit Deiner Rolle geteilte) (GET /person-views) |  |

## access

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getRoles` | Rollen (eingebaute und eigene) (GET /roles) |  |
| `getUsers` | Zugänge zur Verwaltung (GET /users) |  |
| `getUsersIdPermissions` | Effektive Rechte eines Zugangs prüfen (GET /users/{id}/permissions) |  |
| `getApiTokens` | API-Schlüssel (GET /api-tokens) |  |
| `getAuditEvents` | Änderungsprotokoll (neueste zuerst) (GET /audit-events) |  |

## system

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getOverviewCounts` | Wartende Arbeit für Übersicht und Navigation; null, wo der Zugang das Modul nicht lesen darf (GET /overview/counts) |  |
| `getJobs` | Eigene Hintergrundaufgaben: laufende und die der letzten 24 Stunden (GET /jobs) |  |
| `getJobsId` | Eine Hintergrundaufgabe (GET /jobs/{id}) |  |
| `getWebhooks` | Webhooks mit Zustellstatistik (GET /webhooks) |  |
| `getWebhooksIdDeliveries` | Letzte 50 Zustellungen eines Webhooks (GET /webhooks/{id}/deliveries) |  |

## communication

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getMessages` | Versendete E-Mails (GET /messages) |  |
| `getMailTemplates` | Vorlagen: eigene und System-Texte (Einladung, Passwort zurücksetzen) (GET /mail-templates) |  |
| `getMessagesStatus` | Ob der Versand gerade pausiert ist (und warum) (GET /messages/status) |  |
| `getMessagesId` | Nachricht mit Zustellprotokoll (GET /messages/{id}) |  |
| `getPersonsIdDeliveries` | E-Mails an eine Person (GET /persons/{id}/deliveries) |  |

## documents

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getFolders` | Alle Ordner (GET /folders) |  |

## privacy

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getPersonsIdPrivacy` | Datenschutz einer Person: Einwilligungen, Löschsperre, was eine Anonymisierung verhindert (GET /persons/{id}/privacy) |  |
| `getPrivacyReview` | Archivierte Personen, deren letzte Änderung länger als die Löschfrist zurückliegt (zur Prüfung, nichts wird ohne Klick gelöscht) (GET /privacy/review) |  |

## tasks

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getTasks` | Aufgaben: offen (Standard), meine oder erledigt (GET /tasks) |  |
| `postTasks` | Aufgabe anlegen (die zugewiesene Person bekommt eine E-Mail) (POST /tasks) | ja · yes |
| `getTasksAssignees` | Wem eine Aufgabe gegeben werden kann (aktive Zugänge) (GET /tasks/assignees) |  |

## business

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getBusiness` | Angaben zum Betrieb und Empfänger der Wochenmail (GET /business) |  |
| `getGaps` | Was nicht eingetragen ist, mit Quelle (GET /gaps) |  |

## care

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getCareEvents` | Unterstützung und Begehungen, neueste zuerst (GET /care-events) |  |
| `getAppointments` | Benannte Personen und übertragene Pflichten (GET /appointments) |  |
| `getElsewhere` | Wo andere Unterlagen liegen (GET /elsewhere) |  |

## topics

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getActivities` | Tätigkeiten mit ihren Themen (GET /activities) |  |
| `getTopics` | Themen mit früheren, geltenden und künftigen Fristen (GET /topics) |  |
| `getIntervalCatalogue` | Hinterlegte Fristen mit Quelle, die des eigenen Unfallversicherungsträgers zuerst (GET /interval-catalogue) |  |

## employees

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getEmployees` | Beschäftigte mit dem Stand je Thema (GET /employees) |  |
| `getEmployeesId` | Eine Person mit Tätigkeiten, Themen und Stand (GET /employees/{id}) |  |

## instructions

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getInstructions` | Unterweisungen und Bescheinigungen, neueste zuerst (GET /instructions) |  |
| `postInstructions` | Unterweisung planen (POST /instructions) | ja · yes |
| `getInstructionsId` | Eine Unterweisung mit Personen, Themen und Nachweis (GET /instructions/{id}) |  |
| `patchInstructionsId` | Geplante Unterweisung ändern (If-Match) (PATCH /instructions/{id}) | ja · yes |

## equipment

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getEquipment` | Geräte mit dem Stand ihrer Prüfungen (GET /equipment) |  |
| `getEquipmentId` | Ein Gerät mit Prüfungen und Ergebnissen (GET /equipment/{id}) |  |

## assessments

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getAssessments` | Gefährdungsbeurteilungen (GET /assessments) |  |
| `getAssessmentsId` | Eine Gefährdungsbeurteilung mit Fassungen und Maßnahmen (GET /assessments/{id}) |  |

## measures

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getMeasures` | Maßnahmen, nach Fälligkeit (GET /measures) |  |

## due

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getDue` | Was ansteht, in vier Gruppen; nur aus Bereichen, die Du lesen darfst (GET /due) |  |
