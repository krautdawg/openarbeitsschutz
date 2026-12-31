# Agenten verbinden (MCP) · Connecting agents (MCP)

[Deutsch](#deutsch) · [English](#english) · [Für Entwickler:innen](#für-entwicklerinnen)

## Deutsch

Die App hat einen MCP-Server unter `https://<deine-instanz>/mcp`. Ein KI-Assistent wie Claude arbeitet darüber mit Deinem Zugang: Er sieht und darf genau das, was Du siehst und darfst, auf Wunsch weniger. Jeder Aufruf steht unter **Einstellungen → Agenten**.

**Der Zugriff ist aus, bis die Leitung ihn einschaltet** (Einstellungen → Betrieb). Was ein Assistent liest, auch Namen von Beschäftigten, geht an seinen Anbieter. Klär das vorher, auch mit dem Betriebsrat, falls es einen gibt.

Was ein Agent kann: lesen, was ansteht und was fehlt, dazu Beschäftigte, Unterweisungen, Geräte, Beurteilungen und Maßnahmen. Schreiben darf er drei Dinge: eine Unterweisung planen, sie ändern, solange sie geplant ist, und Aufgaben anlegen.

Was er nicht kann: eine Unterweisung durchführen, Nachweise ablegen oder abhaken, Mängel schließen, Fristen festlegen, Beurteilungen freigeben, Listen übernehmen, löschen, die Mappe oder den Gesamtexport holen, Zugänge und Rollen ändern. Geburtsdaten und den Inhalt von Dateien bekommt er nicht. Was ein Agent anlegt oder ändert, trägt Deinen Namen mit dem Zusatz „Agent: …“, auch im Änderungsprotokoll.

### Claude Code

```sh
claude mcp add --transport http openarbeitsschutz https://<deine-instanz>/mcp
```

Beim ersten Aufruf öffnet sich der Browser: Melde Dich an, wähle „Nur lesen“ oder „Lesen und ändern“ und die Gültigkeit, dann **Erlauben**. Bequemer geht es mit dem [Plugin](../plugins/openarbeitsschutz/README.md); es bringt auch den Skill `arbeitsschutz-woche` mit.

### Claude Desktop und claude.ai

Einstellungen → Konnektoren → **Eigenen Konnektor hinzufügen**. URL: `https://<deine-instanz>/mcp`. Danach **Verbinden**, anmelden, erlauben.

### Skripte und Programme ohne OAuth

Unter **Einstellungen → Agenten → Token für Skripte** erstellst Du ein Token (`ov_pat_…`). Es wird nur einmal angezeigt. Schick es als Kopfzeile `Authorization: Bearer <Token>` an `/mcp` oder an die API (`/api/v1`, Beschreibung unter `/api/docs`). Du kannst es auf „Nur lesen“ und auf bestimmte Bereiche beschränken. Ein neues Passwort beendet alle Deine Tokens und Verbindungen.

### Trennen

**Einstellungen → Agenten → Trennen** beim jeweiligen Agenten. Das wirkt sofort: Der nächste Aufruf bekommt 401. Ein gesperrter Zugang nimmt alle seine Agenten mit.

### Öffentliche Demo

In der Demo kannst Du mit einem der beiden Demo-Zugänge (Leitung oder Erfassung) einen Agenten verbinden. Der Zugang gehört allen Besuchern: Jeder sieht die Agenten der anderen und kann sie trennen. Ab dem elften Token fällt das älteste weg, und mit jedem Zurücksetzen der Demo sind alle Tokens weg. Gib keine echten Daten ein.

## English

The app has an MCP server at `https://<your-instance>/mcp`. An AI assistant such as Claude works through it with your account: it sees and may do exactly what you see and may do, or less if you choose. Every call is listed under **Settings → Agents**.

**Access is off until the management switches it on** (Settings → Business). What an assistant reads, including names of employees, goes to its provider. Settle that first, also with the works council if there is one.

What an agent can do: read what is due and what is missing, and employees, instructions, equipment, assessments and measures. It may write three things: plan an instruction, change it while it is only planned, and add tasks.

What it cannot do: hold an instruction, file or tick proofs, close defects, set intervals, release assessments, take over lists, delete, fetch the folder or the full export, change accounts and roles. It gets no birth dates and no content of files. What an agent creates or changes carries your name with the note "Agent: …", in the audit log as well.

### Claude Code

```sh
claude mcp add --transport http openarbeitsschutz https://<your-instance>/mcp
```

On first use your browser opens: sign in, choose "Read only" or "Read and change" and how long it is valid, then **Allow**. The [plugin](../plugins/openarbeitsschutz/README.md) does this in one step and brings the skill `arbeitsschutz-woche`.

### Claude Desktop and claude.ai

Settings → Connectors → **Add custom connector**. URL: `https://<your-instance>/mcp`. Then **Connect**, sign in, allow.

### Scripts and programs without OAuth

Under **Settings → Agents → Token for scripts** you create a token (`ov_pat_…`). It is shown only once. Send it as the header `Authorization: Bearer <token>` to `/mcp` or to the API (`/api/v1`, described at `/api/docs`). You can limit it to read only and to certain areas. A new password ends all your tokens and connections.

### Disconnecting

**Settings → Agents → Disconnect** next to the agent. It takes effect at once: the next call gets 401. A locked account takes all its agents with it.

### Public demo

In the demo you can connect an agent with one of the two demo accounts (Leitung or Erfassung). The account belongs to every visitor: everyone sees the others' agents and can disconnect them. From the eleventh token on the oldest one goes, and every reset of the demo removes all tokens. Do not enter real data.

## Für Entwickler:innen

- `src/server/agents/index.ts`: `registerAgentHooks` (vor dem Actor-Hook: Token auflösen, Rate-Limit, Aufrufprotokoll) und `registerAgentEndpoints` (MCP und OAuth); `app.ts` ruft beide.
- `src/server/agents/mcp.ts`: Werkzeuge aus dem OpenAPI-Dokument, eines je `operationId`; über 60 sichtbaren Operationen drei Meta-Werkzeuge (`search_operations`, `describe_operation`, `call_operation`). Jeder Aufruf läuft als interne Anfrage derselben Route mit dem Token, also mit Rechten, Validierung, Idempotenz und Audit.
- `src/server/agents/oauth.ts`: OAuth 2.1 (Metadaten, dynamische Registrierung, PKCE S256, Zustimmung unter `/app/verbinden`, Token nur für `/mcp`).
- `src/server/agents/tokens.ts`: persönliche Tokens `ov_pat_`, OAuth-Tokens `ov_oat_`, höchstens 10 aktive je Zugang, nur der Hash gespeichert, Aufrufe 90 Tage.
- Produktteil in `src/server/policy.ts`: `TAG_MODULES` (API-Tags, die kein Modul sind), `AGENT_HIDDEN_PATHS` (Pfade, die nie Werkzeug werden) und `AGENT_WRITES` (alles, was ein Agent schreiben darf). `src/server/safety/agentGate.ts` setzt beides und den Schalter auch für API-Schlüssel durch.
- Tests: `tests/agents/`, E2E `e2e/81-agents.spec.ts`.
