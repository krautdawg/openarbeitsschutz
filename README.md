<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="plugins/openarbeitsschutz/assets/banner-compact-dark.png">
  <source media="(max-width: 600px)" srcset="plugins/openarbeitsschutz/assets/banner-compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="plugins/openarbeitsschutz/assets/banner-dark.png">
  <img src="plugins/openarbeitsschutz/assets/banner-light.png" alt="OpenArbeitsschutz: Ayla hat noch nicht unterschrieben. Ein rostroter, leerer Platz zwischen zwei gedeckten. Erfundene Namen.">
</picture>

# OpenArbeitsschutz: Unterweisungen, Prüfungen und ihre Nachweise

Quelloffene Web-App für kleine Betriebe in Deutschland. Sie führt die Ablage zum Arbeitsschutz: wer worin unterwiesen wurde, welches Gerät wann geprüft wurde, und wo der Nachweis dazu fehlt. [English summary](#english)

**[Demo öffnen](https://openarbeitsschutz.saas-killer.de/app/anmelden)**: eine erfundene Tischlerei mit fünf Beschäftigten, ohne Registrierung. Bitte keine echten Daten eintragen. **[Beispielmappe (PDF)](src/landing/beispiel-mappe.pdf)**

## Was die App macht

- **Datum und Nachweis sind zwei Dinge.** Ein Platz ist erst gedeckt, wenn beides da ist. Fehlt die Unterschrift auf der Liste, steht das da, auch wenn der Tag stimmt.
- **Eine Liste für die Woche.** Jetzt, zu klären, in den nächsten 30 Tagen. Jede Zeile nennt den nächsten Schritt. Darunter steht, was gar nicht eingetragen ist. Montags kommt eine E-Mail mit drei Zahlen, ohne Namen.
- **Unterweisungen.** Termin planen, Liste drucken, Anwesende ankreuzen, Foto ablegen. Wer gefehlt hat, bleibt fällig. Unter 18 gilt die kürzere Frist.
- **Geräte und Prüfungen.** Mit Bericht, Ergebnis und Mangel. Ein Mangel bleibt offen, bis ihn jemand schließt.
- **Beurteilung und Maßnahmen.** Das Ergebnis aus dem Programm Deiner Berufsgenossenschaft ablegen oder eine eigene Fassung schreiben. Erledigt und wirksam sind zwei Angaben.
- **Jede Frist nennt ihre Quelle:** Vorschrift, Unfallversicherungsträger, Richtwert oder eigene Festlegung.
- **Excel-Liste übernehmen,** mit Vorschau und Rückweg. **Mappe als PDF,** mit einer Liste dessen, was fehlt. **Alle Daten als ZIP.**

### Was sie nicht macht

Sie bewertet nicht, ob ein Betrieb seine Pflichten einhält, und ersetzt weder Betriebsarzt noch Fachkraft für Arbeitssicherheit. Gefährdungen finden die kostenlosen Programme der Berufsgenossenschaften besser: Fang dort an. Gesundheitsdaten gehören nicht hinein, es gibt kein Feld dafür. Nicht dabei sind Gefahrstoffverzeichnis, Vorsorgekartei und Verbandbuch.

> **Was noch niemand geprüft hat:** Das Einlesen ist nur mit erfundenen Listen getestet. Werte sind für VBG, BGN und BGW hinterlegt, und noch keine Fachkraft hat sie durchgesehen. Alle Grenzen und Quellen: [docs/grenzen-und-quellen.md](docs/grenzen-und-quellen.md)

Hilfst Du uns dabei? [Issue schreiben](https://github.com/krautdawg/openarbeitsschutz/issues/new/choose), bitte ohne Namen und ohne Deine Liste.

**[Anleitung](docs/anleitung.md)** · **[Betrieb](docs/operations.md)** · **[Neu in v0.1.0](docs/releases/v0.1.0.md)** · **[Mitmachen, Fehler melden](CONTRIBUTING.md)** · **Muster zum Datenschutz:** [Verarbeitungsverzeichnis](docs/muster-verarbeitungsverzeichnis.md), [Information für Beschäftigte](docs/muster-information-beschaeftigte.md)

## KI-Assistenten (MCP-Server)

Unter `/mcp` läuft ein MCP-Server. Der Zugriff ist aus, bis der Betrieb ihn einschaltet. Danach liest ein Assistent mit den Rechten der Person, die ihn verbunden hat. Schreiben darf er nur geplante Unterweisungen und Aufgaben. Durchführen, Nachweise ablegen, Fristen festlegen und freigeben bleibt bei Menschen. Was er liest, geht an seinen Anbieter. Anleitung: [docs/agents.md](docs/agents.md), alle Werkzeuge: [docs/tools.md](docs/tools.md)

```sh
claude mcp add --transport http openarbeitsschutz https://<deine-instanz>/mcp
```

Für Claude Code gibt es ein Plugin mit dem Skill `arbeitsschutz-woche`, der aus offenen Punkten Termine und Aufgaben macht ([Seite des Plugins](plugins/openarbeitsschutz/README.md)):

```text
/plugin install openarbeitsschutz --marketplace krautdawg/openarbeitsschutz
```

## Selbst betreiben

```sh
git clone https://github.com/krautdawg/openarbeitsschutz && cd openarbeitsschutz
install -m 600 /dev/null deploy/.env
# in deploy/.env eintragen: DOMAIN, POSTGRES_PASSWORD, DATA_KEY (openssl rand -base64 32), SMTP_URL, MAIL_FROM
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
# https://<DOMAIN>/app/ öffnen und den Betrieb anlegen
```

Bewahre `DATA_KEY` getrennt von der Datensicherung auf. Betrieb, Sicherung und Updates: [docs/operations.md](docs/operations.md). Eine gehostete Ausgabe ist geplant und noch nicht buchbar.

## Entwickeln

Node 24 führt TypeScript direkt aus, Fastify 5 + zod, Kysely + pg auf PostgreSQL 18, React 19 + Vite, CSS mit Tokens, vitest, Playwright, ein Docker-Image.

### Lokal starten

```sh
cp .env.example .env              # Werte prüfen; Geheimnisse nie committen
npm ci
npm run dev                       # startet Postgres und Mailpit (docker compose), migriert, API + Vite
```

App: http://localhost:5173/app/ (Vite, leitet `/api`, `/mcp`, `/oauth` und `/.well-known` an 3400 weiter). Landingpage: http://localhost:3400/ (nach `npm run build`). Mailpit: http://localhost:18126. API-Doku: http://localhost:3400/api/docs. MCP: http://localhost:3400/mcp, Anleitung in `docs/agents.md`.

Beim ersten Aufruf legst Du die Organisation und den ersten Admin an. Ohne Klicken: `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed:accounts` (optional `TEST_EMAIL`/`TEST_PASSWORD`). Demo-Daten: `DEMO_MODE=true npm run seed:demo` (beide Zugänge stehen auf der Anmeldeseite).

### Prüfen

```sh
npm run typecheck
npm run lint
npm run docs -- --check           # Werkzeugliste docs/tools.md aktuell?
npm test                          # vitest, braucht Postgres (TEST_DATABASE_URL) und Mailpit
npm run test:e2e                  # Playwright, baut und startet die App auf 3710
npm run build && docker build -t openarbeitsschutz .
npx @fission-ai/openspec validate --all --strict
```

Starte immer nur eine Testsuite auf einmal.

Regeln für Änderungen: [AGENTS.md](AGENTS.md). Entscheidungen: [docs/decisions.md](docs/decisions.md). Fachlicher Entwurf: `openspec/changes/openarbeitsschutz-core/`. Gestaltung: [DESIGN.md](DESIGN.md).

## English

OpenArbeitsschutz is an open-source web app for small businesses in Germany. It keeps their occupational-safety records: who was instructed in what, which machine was inspected when, and where the proof is still missing. A date alone is not enough; the place is covered only once date and proof are both there. It reads your Excel lists, names the source of every interval, sends a weekly mail without names and prints one PDF folder that also lists what is missing. App, landing page, mails and guides are in German and English; the papers are in German. [Open the demo](https://openarbeitsschutz.saas-killer.com/app/anmelden) (invented data, no registration).

It records and reminds. It does not judge whether a business meets its duties and does not replace the occupational physician or the safety specialist. The free programs of the accident insurers are better at finding hazards. Intervals are stored for VBG, BGN and BGW only, and no safety specialist has reviewed them yet. Reading lists has been tested with invented files only. [Limits](docs/grenzen-und-quellen.md#in-english) · [User guide](docs/guide.md) · [Release notes](docs/releases/v0.1.0.md#english) · [Connecting agents](docs/agents.md#english) · [Plugin for Claude Code](plugins/openarbeitsschutz/README.md#english)

## Lizenz

[AGPL-3.0-only](LICENSE), Herkunft und Schriften in [NOTICE](NOTICE). Aufgebaut auf dem Chassis der SaaS-Killer-Suite, abgeleitet aus [OpenVerein](https://github.com/KI-Klub-Werder-e-V/openverein) (`a90c228`, `MODULES.md`).
