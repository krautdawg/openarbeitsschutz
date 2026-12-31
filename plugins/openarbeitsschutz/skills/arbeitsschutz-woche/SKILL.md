---
name: arbeitsschutz-woche
description: Die Woche im Arbeitsschutz eines kleinen Betriebs mit OpenArbeitsschutz planen (plan the week's safety work). Use it when the person asks what is due this week, which proofs are missing, whom to instruct next, or wants the open safety items turned into dates and tasks.
---

# Arbeitsschutz-Woche

Antworte in der Sprache der Person, auf Deutsch mit „Du“. Es gelten die Regeln im Skill `openarbeitsschutz`: lesen, vorschlagen, auf ein Ja warten, nichts bewerten.

1. Lies `getAuthMe`, `getDue` und `getGaps`, dazu `getTasks` und `getInstructions` mit `held: false`, damit Du nichts doppelt planst.
2. Nenne zuerst offene Mängel, dann was überfällig oder heute fällig ist, dann was zu klären ist. Höchstens zehn Zeilen, jede mit Person oder Gerät, Tag und der Stelle, die die Frist gesetzt hat. Den Rest fasst Du in einer Zahl zusammen.
3. Trenn drei Fälle, denn sie brauchen verschiedene Schritte:
   - Die Sache steht noch aus: Unterweisung oder Prüfung planen.
   - Die Sache ist gemacht, aber das Papier fehlt: unterschriebene Liste oder Bericht suchen und in der App ablegen.
   - Die Frist oder das Datum fehlt: Das legt die Person fest, Du schlägst keinen Wert vor.
4. Fass Unterweisungen zusammen. Wer dasselbe Thema braucht, kommt in einen Termin. Frag nach Tag und wer unterweist, zeig den Entwurf mit Themen und Personen, und warte auf ein Ja. Dann `postInstructions`.
5. Biete für den Rest Aufgaben an (`postTasks`), jede mit einem Tag. Bei Prüfungen durch andere ist die Aufgabe, den Termin zu vereinbaren.
6. Sag am Ende, was nur die Person kann, und nenne die Seite: durchführen und Anwesenheit eintragen, Nachweis ablegen, Mangel schließen, Frist festlegen.
7. Nenne auch, was gar nicht eingetragen ist (`getGaps`). Die Liste kann unvollständig sein, wenn Angaben fehlen.

Wie eine Unterweisung inhaltlich aussehen muss, legst Du nicht fest. Ob der Betrieb seine Pflichten einhält, beurteilst Du nicht.
