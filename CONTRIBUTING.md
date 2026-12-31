# Mitmachen bei OpenArbeitsschutz

Sicherheitslücken bitte **nicht** als Issue melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Du nutzt OpenArbeitsschutz

Schreib ein [Issue](https://github.com/krautdawg/openarbeitsschutz/issues/new/choose): was nicht klappt, was fehlt. Du musst nichts programmieren können.

Bitte poste keine echten Namen, Daten oder Zugangsdaten, auch nicht in Screenshots. Angaben zur Gesundheit gehören nie in ein Issue.

Am meisten helfen uns gerade drei Dinge, die wir selbst nicht prüfen konnten:

- **Eine echte Liste einlesen.** Getestet haben wir nur mit erfundenen. Schreib uns die Überschriften der Spalten und was nicht erkannt wurde. Häng die Liste selbst nie an, auch nicht geschwärzt.
- **Die Fristen durchsehen.** Du bist Fachkraft für Arbeitssicherheit oder Betriebsarzt? Sieh in [Grenzen und Quellen](docs/grenzen-und-quellen.md) nach, ob ein Wert oder eine Quelle nicht stimmt.
- **Werte Deines Unfallversicherungsträgers.** Hinterlegt sind nur VBG, BGN und BGW. Nenn uns den Träger, den Wert und den Link zur Vorschrift.

## Du willst Code beitragen

**Pull Requests von außen nehmen wir im Moment nicht an.** Dafür fehlt noch eine Vereinbarung über die Rechte an Beiträgen. Bis es sie gibt, hilft ein genaues Issue am meisten: was Du tust, was passiert, was passieren soll.

Für Deine eigene Kopie: Du brauchst Node 24 und Docker. Einrichtung und Prüfbefehle stehen im README unter [Lokal starten](README.md#lokal-starten) und [Prüfen](README.md#prüfen), die Regeln im Code in [AGENTS.md](AGENTS.md). Nach einer Änderung an der API führst Du `npm run docs` aus.

## Lizenz

OpenArbeitsschutz steht unter der [AGPL-3.0-only](LICENSE).

## English

Report bugs and wishes as an [issue](https://github.com/krautdawg/openarbeitsschutz/issues/new/choose), in English or German, without real names, data or credentials, and never with anything about somebody's health. Three things help us most, because we could not check them ourselves: reading a real staff or equipment list, a safety specialist or occupational physician looking through the [intervals](docs/grenzen-und-quellen.md#in-english), and values of accident insurers other than VBG, BGN and BGW, with a link to the rule. Never attach a list, not even a redacted one: the column headings are enough. Report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

We cannot accept pull requests from outside at the moment, because there is no contributor agreement yet. You may change your own copy under the AGPL-3.0-only.
