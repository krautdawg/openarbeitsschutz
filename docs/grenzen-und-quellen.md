# Grenzen und Quellen

## Was die App nicht macht

- **Sie bewertet nichts.** Sie zeigt, was eingetragen ist und was fehlt. Ob ein Betrieb seine Pflichten einhält, sagt sie nicht. Es gibt keine Prozentzahl und keine Ampel.
- **Sie ersetzt niemanden.** Betriebsarzt und Fachkraft für Arbeitssicherheit bleiben nötig, eine Rechtsberatung ist sie nicht.
- **Sie findet keine Gefährdungen** und bringt keine fertigen Texte mit. Dafür gibt es die kostenlosen Programme der Unfallversicherungsträger. Einige davon erinnern auch an die Beurteilung oder planen Unterweisungen.
- **Sie kennt nicht alle Regeln.** Werte sind nur für VBG, BGN und BGW hinterlegt. Die Vorschriften 1 und 2 ändern sich nach und nach, je Träger zu einem anderen Tag. Die App merkt das nicht selbst.
- **Nicht dabei in Version 1:** Gefahrstoffverzeichnis, Vorsorgekartei, Verbandbuch und Unfallanzeigen, Unterschrift am Bildschirm, Zugänge für Beschäftigte. Für vieles davon trägst Du ein, wo es liegt.
- **Keine Gesundheitsdaten.** Es gibt kein Feld dafür. Dateien und Notizen prüft die App nicht darauf, das bleibt bei Dir.

## Was noch niemand geprüft hat

- Die Listen in `docs/import-samples/` sind erfunden. Mit der echten Datei eines Betriebs ist das Einlesen noch nicht getestet.
- Fristen und Texte hat noch keine Fachkraft für Arbeitssicherheit durchgesehen.
- Ob ein Foto der unterschriebenen Liste für § 14 Abs. 2 GefStoffV genügt, ist offen. Die App rät, das Papier aufzuheben.

## Hinterlegte Fristen

Gelesen am 29.12.2026 in den verlinkten Texten. „In der Regel“ steht so in der Quelle. Quelle im Code: `src/shared/safety/catalogue.ts`.

| Wofür | Gilt für | Wert | Gesetzt von | Quelle |
|---|---|---|---|---|
| Arbeitsstätte | alle | 12 Monate | Vorschrift | [§ 6 Abs. 4 ArbStättV](https://www.gesetze-im-internet.de/arbst_ttv_2004/__6.html) |
| Arbeitsmittel | alle | 12 Monate | Vorschrift | [§ 12 Abs. 1 BetrSichV](https://www.gesetze-im-internet.de/betrsichv_2015/__12.html) |
| Gefahrstoffe | alle | 12 Monate | Vorschrift | [§ 14 Abs. 2 GefStoffV](https://www.gesetze-im-internet.de/gefstoffv_2010/__14.html) |
| Unter 18 Jahren | alle | 6 Monate | Vorschrift | [§ 29 Abs. 2 JArbSchG](https://www.gesetze-im-internet.de/jarbschg/__29.html) |
| Unterstützung bei der Beurteilung, bis 20 Beschäftigte | VBG | 36 Monate | Unfallversicherungsträger | [VBG, Vorschrift 2, Anlage 1 Abschnitt I, in Kraft seit 01.12.2025](https://cdn.vbg.de/media/656e3cf15a8a4604b60dfe7c27afad8b/dld:attachment/DGUV_Vorschrift_2_VBG.pdf) |
| Schulung der Unternehmerin oder des Unternehmers, alternative Betreuung | VBG | 36 Monate | Unfallversicherungsträger | [VBG, Vorschrift 2, Anlage 3, in Kraft seit 01.12.2025](https://cdn.vbg.de/media/656e3cf15a8a4604b60dfe7c27afad8b/dld:attachment/DGUV_Vorschrift_2_VBG.pdf) |
| Unterstützung bei der Beurteilung, bis 20 Beschäftigte, Gruppe 1 | BGN | 12 Monate | Unfallversicherungsträger | [BGN, Vorschrift 2, Anlage 1 Abschnitt I, Tabelle 1, in Kraft seit 01.01.2026](https://www.bgn.de/asd-bgn/fragen-und-antworten/DGUV_Vorschrift_2.pdf) |
| Unterstützung bei der Beurteilung, bis 20 Beschäftigte, Gruppe 2 | BGN | 36 Monate | Unfallversicherungsträger | [BGN, Vorschrift 2, Anlage 1 Abschnitt I, Tabelle 1, in Kraft seit 01.01.2026](https://www.bgn.de/asd-bgn/fragen-und-antworten/DGUV_Vorschrift_2.pdf) |
| Unterstützung bei der Beurteilung, bis 20 Beschäftigte, Gruppe 3 | BGN | 60 Monate | Unfallversicherungsträger | [BGN, Vorschrift 2, Anlage 1 Abschnitt I, Tabelle 1, in Kraft seit 01.01.2026](https://www.bgn.de/asd-bgn/fragen-und-antworten/DGUV_Vorschrift_2.pdf) |
| Unterweisung | BGN | 12 Monate | Unfallversicherungsträger | [BGN, Vorschrift 1, § 4 Abs. 1, in Kraft seit 01.01.2015](https://www.bgn.de/seminare/informationen-fuer-spezielle-zielgruppen/sicherheitsbeauftragte-sibe/DGUV_Vorschrift_1.pdf) |
| Fortbildung in Erster Hilfe | BGN | 24 Monate, in der Regel | Unfallversicherungsträger | [BGN, Vorschrift 1, § 26 Abs. 3, in Kraft seit 01.01.2015](https://www.bgn.de/seminare/informationen-fuer-spezielle-zielgruppen/sicherheitsbeauftragte-sibe/DGUV_Vorschrift_1.pdf) |
| Unterstützung bei der Beurteilung, bis 20 Beschäftigte, Gruppe 2 | BGW | 36 Monate | Unfallversicherungsträger | [BGW, Vorschrift 2, Anlage 1 Abschnitt I, Ausgabe 05/2026](https://www.bgw-online.de/resource/blob/13906/cfaa018b4cdf630fb9b72375e906be9a/dguv-vorschrift2-betriebsaerzte-und-fachkraefte-fuer-arbeitssicherheit-data.pdf) |
| Unterstützung bei der Beurteilung, bis 20 Beschäftigte, Gruppe 3 | BGW | 60 Monate | Unfallversicherungsträger | [BGW, Vorschrift 2, Anlage 1 Abschnitt I, Ausgabe 05/2026](https://www.bgw-online.de/resource/blob/13906/cfaa018b4cdf630fb9b72375e906be9a/dguv-vorschrift2-betriebsaerzte-und-fachkraefte-fuer-arbeitssicherheit-data.pdf) |
| Fortbildung in Erster Hilfe (Mustertext, bei Deinem Unfallversicherungsträger noch nicht unbedingt in Kraft) | erst, wenn Dein Träger ihn in Kraft setzt | 36 Monate, in der Regel | Richtwert | [DGUV, Mustertext der Vorschrift 1, § 26 Abs. 3, Stand 12/2026](https://publikationen.dguv.de/widgets/pdf/download/article/5316) |
| Wartung Feuerlöscher (der Hersteller kann länger erlauben, eine kürzere Herstellerfrist zählt) | alle | 24 Monate | Richtwert | [ASR A2.2, Nr. 7.4.2](https://www.baua.de/DE/Angebote/Regelwerk/ASR/pdf/ASR-A2-2.pdf?__blob=publicationFile) |
| Kran, durch eine befähigte Person (fahrbarer Turmdrehkran: halbjährlich; für einige Krane kommt eine eigene Prüfung durch Prüfsachverständige dazu) | alle, nur Geräte nach Anhang 3 | 12 Monate | Vorschrift | [Anhang 3 BetrSichV, Abschnitt 1, Tabellen 1 und 2](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html) |
| Flüssiggasanlage, ortsveränderlich oder in und an Fahrzeugen | alle, nur Geräte nach Anhang 3 | 24 Monate | Vorschrift | [Anhang 3 BetrSichV, Abschnitt 2, Tabelle 1](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html) |
| Flüssiggasanlage, ortsfest | alle, nur Geräte nach Anhang 3 | 48 Monate | Vorschrift | [Anhang 3 BetrSichV, Abschnitt 2, Tabelle 1](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html) |
| Flüssiggas in Räumen unter Erdgleiche, Räucheranlage, Baumaschine, Entnahme aus der Flüssigphase, Fahrzeug mit Flüssiggasmotor außerhalb der StVZO | alle, nur Geräte nach Anhang 3 | 12 Monate | Vorschrift | [Anhang 3 BetrSichV, Abschnitt 2, Tabelle 1](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html) |
| Maschinentechnik für Bühne und Veranstaltung, durch eine befähigte Person (dazu alle vier Jahre durch Prüfsachverständige) | alle, nur Geräte nach Anhang 3 | 12 Monate | Vorschrift | [Anhang 3 BetrSichV, Abschnitt 3](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html) |

Für die meisten Maschinen steht keine Prüffrist darin, weil sie der Betrieb nach § 3 Abs. 6 BetrSichV selbst festlegt. Für überwachungsbedürftige Anlagen ([Anhang 2](https://www.gesetze-im-internet.de/betrsichv_2015/anhang_2.html)) nennt die Verordnung eigene Höchstfristen; die App kennt sie nicht, Du trägst sie ein.

Bei Geräten nach Anhang 2 und 3 rechnet die App ab dem alten Fälligkeitstag ([§ 14 Abs. 5 BetrSichV](https://www.gesetze-im-internet.de/betrsichv_2015/__14.html)). Zwei Feinheiten bildet sie nicht ab: War das Gerät am Fälligkeitstag außer Betrieb, beginnt die Frist mit der Prüfung neu; und eine Prüfung bis zwei Monate nach dem Termin gilt noch als fristgerecht. In beiden Fällen nennt die App den früheren Tag.

Wie viele Ersthelfer:innen ein Betrieb braucht, steht in § 26 der Vorschrift 1 Deines Unfallversicherungsträgers ([Mustertext der DGUV](https://publikationen.dguv.de/widgets/pdf/download/article/5316)). Die App zeigt, wer benannt ist und ob ein Kurs eingetragen ist, und rechnet keine Zahl aus. Der eigene Entwurf mit allen Fundstellen liegt in `openspec/changes/openarbeitsschutz-core/`.

## In English

The app records and reminds. It does not judge whether a business meets its duties and does not replace the occupational physician or the safety specialist. Intervals are stored only for the insurers VBG, BGN and BGW, read on 29 December 2026; for every other insurer you enter value and source. Not included in version 1: register of hazardous substances, file on preventive health care, first-aid log and accident reports, signing on the screen, accounts for employees. The import has been tested with invented lists only, and no safety specialist has reviewed the intervals yet.
