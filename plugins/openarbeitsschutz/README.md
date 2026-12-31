<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="assets/banner-compact-dark.png">
  <source media="(max-width: 600px)" srcset="assets/banner-compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
  <img src="assets/banner-light.png" alt="OpenArbeitsschutz: Ayla hat noch nicht unterschrieben. Ein rostroter, leerer Platz zwischen zwei gedeckten. Erfundene Namen.">
</picture>

# OpenArbeitsschutz für Claude Code: die Woche im Arbeitsschutz planen

Das Plugin verbindet Claude Code mit Deiner Installation von OpenArbeitsschutz, der quelloffenen Ablage zum Arbeitsschutz für kleine Betriebe. Claude liest, was fällig ist und welcher Nachweis fehlt, und plant mit Dir Unterweisungen und Aufgaben. Durchführen, Nachweise ablegen und Fristen festlegen bleibt bei Euch.

[Demo](https://openarbeitsschutz.saas-killer.de/app/anmelden) · [Anleitung](../../docs/anleitung.md) · [Quellcode](https://github.com/krautdawg/openarbeitsschutz) · [Datenschutz](#datenschutz) · [English](#english)

## So sieht das aus

Nachgestellt mit erfundenen Angaben:

```text
> /openarbeitsschutz:arbeitsschutz-woche

Offener Mangel: Gabelstapler.
Unterschrift fehlt: Ayla Demir, Gefahrstoffe, 03.11.2026.
  Der Tag ist eingetragen. Such die unterschriebene Liste.
Nicht eingetragen: wer die Wochenmail bekommt.

Soll ich eine Aufgabe anlegen: „Unterschrift von Ayla nachholen“, bis Freitag?
```

## Installieren

Vorher einschalten: Agenten sind gesperrt, bis die Leitung den Zugriff unter **Einstellungen → Betrieb** einschaltet. In der Demo ist er an.

**Claude Code**

```text
/plugin install openarbeitsschutz --marketplace krautdawg/openarbeitsschutz
```

In älteren Versionen mit zwei Befehlen im Terminal:

```sh
claude plugin marketplace add krautdawg/openarbeitsschutz
claude plugin install openarbeitsschutz@openarbeitsschutz
```

Claude Code fragt nach der Adresse Deiner Installation (ohne `/mcp`). Zum Ausprobieren nimmst Du die Demo `https://openarbeitsschutz.saas-killer.de`. Beim ersten Aufruf öffnet sich der Browser: anmelden, auswählen, was der Assistent darf, erlauben.

**Codex** (nur die Werkzeuge, ohne die Skills)

```sh
codex mcp add openarbeitsschutz --url https://<deine-instanz>/mcp
```

**Claude Desktop, claude.ai und andere MCP-Clients:** Adresse `https://<deine-instanz>/mcp`, Schritte in [docs/agents.md](../../docs/agents.md).

## Zwei Skills

| Skill | Was passiert |
|---|---|
| `/openarbeitsschutz:arbeitsschutz-woche` | Nennt offene Mängel, Überfälliges und fehlende Nachweise, fasst Unterweisungen zu Terminen zusammen und legt sie nach Deinem Ja an |
| `openarbeitsschutz` | Die Regeln für die Arbeit in der App. Claude lädt sie von selbst, wenn es darum geht |

Du kannst auch einfach fragen: „Was steht diese Woche im Arbeitsschutz an?“

## Werkzeuge des MCP-Servers

Der Assistent bekommt die Operationen, die Dein Zugang erlaubt, als Werkzeuge. Schreiben kann er mit drei davon:

| Werkzeug | Was es tut |
|---|---|
| `postInstructions`, `patchInstructionsId` | Eine geplante Unterweisung anlegen und ändern |
| `postTasks` | Eine Aufgabe anlegen |

Alle Werkzeuge: [docs/tools.md](../../docs/tools.md)

## Grenzen

- Der Assistent sieht höchstens, was Du siehst. Geburtsdaten und den Inhalt von Dateien bekommt er nie.
- Schreiben darf er nur geplante Unterweisungen und Aufgaben.
- Er beurteilt nicht, ob der Betrieb seine Pflichten einhält, und schreibt keine Gefährdungsbeurteilung.
- Jeder Aufruf steht unter Einstellungen → Agenten. Dort trennst Du die Verbindung.

## Datenschutz

Das Plugin selbst schickt nichts an andere und sammelt nichts. Es speichert kein Token in einer Datei. Claude Code spricht mit der Installation, die Du nennst. Was der Assistent dort liest, geht an seinen Anbieter, auch Namen von Beschäftigten und ihre Unterweisungen. Klär das vorher, auch mit dem Betriebsrat, falls es einen gibt.

## Fragen

**Brauche ich eine eigene Installation?** Für echte Daten ja. [So richtest Du sie ein.](../../README.md#selbst-betreiben) Eine gehostete Ausgabe ist geplant und noch nicht buchbar.

**Kann Claude eine Unterweisung als durchgeführt eintragen?** Nein. Das macht ein Mensch in der App, ebenso Nachweise, Mängel und Fristen.

**Kann Claude unsere Excel-Liste einlesen?** Nein. Das machst Du in der App unter **Beschäftigte → Bestand übernehmen**.

**Was kostet das Plugin?** Nichts. Du brauchst ein eigenes Konto für Claude oder einen anderen Assistenten.

## Entwickeln

```sh
claude plugin validate --strict plugins/openarbeitsschutz
npx vitest run tests/plugin.test.ts
```

## English

The plugin connects Claude Code to your installation of OpenArbeitsschutz, the open-source app that keeps the occupational-safety records of small businesses in Germany. Claude reads what is due and which proof is missing, and plans instructions and tasks with you. Holding instructions, filing proofs and setting intervals stay with you.

[Demo](https://openarbeitsschutz.saas-killer.com/app/anmelden) · [User guide](../../docs/guide.md) · [Connecting agents](../../docs/agents.md#english) · [Privacy](#privacy)

| Skill | What happens |
|---|---|
| `/openarbeitsschutz:arbeitsschutz-woche` | Plan the week: names open defects, overdue items and missing proofs, groups instructions into dates and creates them after your yes |
| `openarbeitsschutz` | The rules for working in the app. Claude loads them by itself |

Install with the commands above. To try it, use the address of the demo, `https://openarbeitsschutz.saas-killer.com`. Agents are blocked until the management switches access on under **Settings → Business**. The assistant may write only planned instructions and tasks, and it never sees birth dates or the content of files. It does not judge whether a business meets its duties.

### Privacy

The plugin itself sends nothing to anyone else and collects nothing. No token is stored in a file. What the assistant reads goes to its provider, including names of employees and their instructions. Every call is listed under Settings → Agents, where you disconnect it.

## Über das Projekt · About

OpenArbeitsschutz ist ein Projekt von SaaS Killer, einer Marke von KI Katapult. Kein Angebot einer Berufsgenossenschaft, der DGUV oder einer Behörde und nicht mit Anthropic oder OpenAI verbunden. OpenArbeitsschutz is a project of SaaS Killer, a brand of KI Katapult. It is not run by an accident insurer, the DGUV or an authority and not affiliated with Anthropic or OpenAI. Claude, Claude Code and Codex are names of their owners.

[AGPL-3.0-only](../../LICENSE) · [Impressum · Legal notice](https://saas-killer.com/de/impressum) · [Sicherheitslücke melden · Report a vulnerability](../../SECURITY.md)
