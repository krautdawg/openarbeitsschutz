---
name: OpenArbeitsschutz
description: Die Arbeitsschutzablage eines kleinen Betriebs
colors:
  board: "#dde3e1"
  sheet: "#fbfcfb"
  sunk: "#cfd7d4"
  rail: "#c2ccc8"
  ink: "#18211f"
  ink-secondary: "#3c4844"
  ink-meta: "#4e5a56"
  hairline: "#bac4c0"
  control-border: "#66736e"
  primer: "#8a2f1c"
  primer-ink: "#fff6f2"
  saved: "#2b5a48"
  error: "#a3093a"
  dark-board: "#131817"
  dark-sheet: "#29312f"
  dark-sunk: "#1e2523"
  dark-rail: "#1c2321"
  dark-ink: "#eaf0ee"
  dark-ink-secondary: "#c0cbc7"
  dark-ink-meta: "#a3b0ab"
  dark-primer: "#d8694b"
  dark-primer-ink: "#1b0905"
  dark-saved: "#9fcfba"
  dark-error: "#ff97ab"
typography:
  stencil:
    fontFamily: "Big Shoulders Stencil Variable, Arial Narrow, sans-serif"
    fontSize: "clamp(3.25rem, 12.4vw, 11.25rem)"
    fontWeight: 800
    lineHeight: 0.94
  display:
    fontFamily: "Overpass Variable, Overpass, Segoe UI, sans-serif"
    fontSize: "clamp(1.875rem, 1.4rem + 1.8vw, 2.75rem)"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "Overpass Variable, Overpass, Segoe UI, sans-serif"
    fontSize: "1.5625rem"
    fontWeight: 700
    lineHeight: 1.12
  body:
    fontFamily: "Overpass Variable, Overpass, Segoe UI, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Overpass Variable, Overpass, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.35
rounded:
  base: "3px"
  card-proof: "12px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
components:
  button:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    height: "48px"
    padding: "8px 24px"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.base}"
    height: "48px"
  place-covered:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    padding: "12px 16px"
  place-bare:
    backgroundColor: "{colors.primer}"
    textColor: "{colors.primer-ink}"
    padding: "12px 16px"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    height: "48px"
---

# Design System: OpenArbeitsschutz (working name)

Data, rules and scope come from `openspec/changes/openarbeitsschutz-core/design.md`; section 6.1 there lists where the prototypes in `docs/design/prototypes/` differ from version 1. Paths below are relative to `docs/design/`.

## Overview

**Creative North Star: "Das Schattenbrett" (the shadow board)**

On a workshop wall each tool has its painted outline. Nobody needs a list to see that the 13 mm spanner is gone. This app does the same with proofs. Every duty the business has entered for a person or a machine gets a **painted place**. A **sheet** covers it, but only when date and proof are both there.

**Key characteristics**
- One rule for colour: it appears only where something is missing.
- The state is told by how the sheet lies, and always by a word as well.
- Grey board, white sheets, ink for actions, primer red for gaps.
- 18 px text, 48 px controls, one short menu.
- No green, no percentage, no shield, no photograph.

## Colors

- **Board** (#dde3e1): the page. The light grey of machine housings, cool, not cream. **Rail** (#c2ccc8): navigation and mail header. **Sheet** (#fbfcfb): covered places, inputs, the current menu entry. **Sunk** (#cfd7d4): hover, wells, skeletons.
- **Ink** (#18211f): text and **every action**: main button, focus, selection. 12.6:1 on the board. **Secondary** (#3c4844) 7.3:1, **meta** (#4e5a56) 5.5:1. **Hairline** (#bac4c0), **control border** (#66736e) 3.8:1.
- **Primer** (#8a2f1c, token `--paint`): red-oxide undercoat, the paint that shows as long as the cover is missing. 6.4:1 on the board, 7.8:1 under its text. **Never** on a button, link, icon or as decoration. `--warn` is the same red as text.
- **Error** (#a3093a, 6.0:1): something failed in the app, or a step cannot be undone. Always with a word. **Saved** (#2b5a48, 6.0:1): "Gespeichert", nothing else; never on a place.

### Dark theme

Its own palette. Board #131817, sheet #29312f, so sheets still stand out from the wall. The primer turns lighter and warmer, #d8694b, with near-black text (5.5:1; 5.1:1 on the board). Ink 15.5:1, secondary 10.7:1, meta 7.9:1. An open defect turns light, because it is always the inverse of the page. Paper previews, QR codes, signature field and mail logo stay a white plate.

All figures come from `node contrast.mjs`, rounded down. It checks the chassis pairs plus this product's own. All pass in both themes; the lowest text pair is 4.9:1 (meta on sunk, light).

**How it switches.** `light-dark(light, dark)`; the system decides, `data-theme="light|dark"` on `<html>` overrides. Print and PDF are always light; mails follow the reader's program.

## Typography

- **Overpass** (variable, 400 and 700, 600 in navigation): everything. Drawn after road-sign lettering, clear at arm's length, with distinct 1, l and I. Tabular figures everywhere.
- **Big Shoulders Stencil** (variable, 800): **only on bare primer, from 28 px up,** a few words at a time. Paint is lettered with a stencil; a sheet is not. Never for headings on the board, labels or data.

Both SIL Open Font License 1.1, self-hosted from `@fontsource-variable/overpass` 6.0.1 and `@fontsource-variable/big-shoulders-stencil` 6.0.2. No external requests. Overpass sits about 0.1em high in its box; the `@font-face` rules in `tokens.css` centre it with `ascent-override` (Safari ignores this and shows it slightly high).

**Scale:** page title 30 to 44 px, section head 25, item head 20, body 18, second lines 16, meta 15, tab bar 13. Prose up to 68ch.

## The place

`prototypes/place.css` holds the drawing, `place()` in `prototypes/build.mjs` the markup.

| State | `data-s` | How it looks | Word (de) | Word (en) |
|---|---|---|---|---|
| Date and proof on file | `ok` | sheet covers all | Nachweis abgelegt | proof on file |
| Due today, this month or within 30 days | `due` | sheet drawn back 6 px | heute fällig, bald fällig | due today, due soon |
| Date passed | `late` | sheet slipped 18 px | überfällig | overdue |
| Proof, signature or usable date missing | `gap` | bare primer | nicht eingetragen, Unterschrift fehlt, Nachweis fehlt, Datum unklar | not entered, signature missing, proof missing, date unclear |
| Open defect | `lock` | solid ink | Mangel offen | defect open |
| No interval set | `unset` | sheet, dashed primer edge | Frist festlegen | set the interval |
| Not needed yet | `before` | primer outline | vor Arbeitsbeginn, erste Prüfung am … | before work starts, first inspection on … |
| Kept in another place | `else` | thin dashed line, names the place | anderswo geführt | kept elsewhere |

- **Order when several apply:** the twelve lines of `design.md` 3.1; `statusOf` decides, the drawing follows. The word "belegt" in the prototypes is replaced.
- **No place, no duty shown.** Nothing assigned means an empty wall. Screen readers hear "nicht zugeordnet". The app never says that a duty does not apply.
- **Three forms:** `list` with a cut corner (signed lists, contracts, assessment), `card` with round corners (certificates), `tag` with a hole (equipment). The form says what kind of proof belongs there.
- **Text order:** topic, state word in bold, date or reason.
- **Whole place is the link.** Hover underlines the word. Focus is a 3 px ink ring outside the shape.
- **Mini form** (`.mini`, 26 x 20 px) for keys and table rows, always beside the word.
- **Motion.** Only when a proof is added: the sheet slides over the place, 420 ms. Off with reduced motion.
- **Forced colours:** every place gets a border, a bare one a thick border.
- **New account.** Do not paint the whole wall on day one. Show three places first (supervision, assessment, first person); further places appear when the user assigns a duty.

**Logo.** Three things on a board and one bare place. `logo.svg` and `favicon.svg` follow the system theme, `prototypes/logo-mail.png` is the 108 px version on a white plate, so it reads on both rail colours.

## Layout

8 px grid with a 4 px half step. Rail 240 px, content up to 1240 px, landing container 1360 px. **Below 861 px**, the chassis breakpoint (the prototypes switch at 1080 px), the rail gives way to a top bar with the business name and a 64 px tab bar. Places lie 8 px apart, like tools on a wall. On a phone they stand in two columns under the person's name; a single one takes the full width.

## Elevation & Depth

Flat. Depth exists only as "sheet on paint". Shadows only for things that float (side sheets, menus).

## Shapes

3 px corners on controls. A 3 px ink rule opens a list, hairlines part the rows. No pills, no side stripes, no cards in cards.

## Components

- **First things** (`.first`): at most three rows above the board, each with thing, reason and one button. Only the first button is filled. Several people with the same duty become one row.
- **Board** (`.board`, `.who`, `.things`): on the overview the four groups of the due list, every row a place; `.who` is the list of employees, `.things` the list of equipment. All must hold at 861 px beside the open rail.
- **Upload place** (`.drop`): a large bare place with "Hier fehlt die Liste." and "Foto ablegen". When the file is there, the sheet shows its name. In the build it is a file input with a real thumbnail and a keyboard label.
- **Preview** (`.result`): before saving, the form shows how the places will look.
- **Folder parts** (`.parts`): what goes in, page number, gaps in it. Beside it what the user hands over and what stays out.
- **Fields:** label above, help below, 48 px. An error says what is wrong and what to enter.
- **Empty, loading, error, confirm** (not drawn): a heading that says what is the case and one action. Loading shows places in the sunk grey, never in primer. An error says first whether something was saved.

## PDF

A4, always light, 10.5 pt, 24 mm margin on the left for punching. The business name is at the top, the product name nowhere. Page 1: supervision, assessment, measures, contents, what is kept elsewhere. Then people, equipment, and the list of gaps. The page per missing signature in the sample is not part of version 1. Each interval names its source. Footer: "Dokumentiert, was eingetragen ist; keine rechtliche Bewertung." and "Seite x von y".

Places lie on a grey field, in tables they appear as mini forms. Printed in black and white the primer becomes dark grey and the words still carry the state. The sample is `prototypes/mappe-beispiel.pdf`, a layout, not a checked legal text.

## E-Mails

One frame for every mail the app or the hosted edition sends: sign-in, invitation, password, weekly summary, export ready, trial, invoice, feedback. The sample is `prototypes/mail-woche.{de,en}.html` with `.txt`.

- **Frame.** Rail-grey bar with logo and name, subject as title, text straight on the board grey, at most 600 px wide, 8 px margin at 360 px. Tables only, colours inline, dark values in one media query. Only the logo is an image, and the mail works without it.
- **Type.** Overpass is named first, but most programs will show Arial or Segoe UI. The layout must hold with those. Text 17 px, notes 15 px. No stencil in mails.
- **Order.** The count in the subject, the date, the places with numbers, one button, the same address as text, why the person gets this mail.
- **The places with numbers.** At most three: now (14 px primer edge), to clarify (primer), in the next 30 days (5 px primer edge). The sample still shows four other ones. A count of zero drops its cell; if all are zero, the mail says so in one sentence. All other mails go without.
- **No names.** No person, machine, illness or accident in any mail. Numbers and a link only.
- **Tone.** "Du" and first name. No alarm, no fines.
- **Both parts say the same.** The plain-text part carries every number and the link. German and English are both complete; the reader's language decides.
- **Dark.** Set for programs that support `prefers-color-scheme`. Others may recolour the mail themselves, so every cell has its word.

## For the builder

- `tokens.css` replaces `src/web/styles/tokens.css`. Every chassis name is there and the chassis `tokens.test.ts` passes. New names: `--paint`, `--paint-ink`, `--field`, `--field-ink`, `--field-ink-2`, `--slip-due`, `--slip-late`, `--cut`, `--font-stencil`. Set `BRAND.themeColor` to `#c2ccc8` and `themeColorDark` to `#1c2321`.
- Fonts: install the two packages at the versions above. `tokens.css` points at their files directly, not at their `index.css`.
- **The rail is light in the light theme.** `app.css` of the chassis has fixed light colours for a dark rail (lines, hover, current entry `#fff`). Replace them with `--rail-*` tokens.
- `.status` in the chassis draws a coloured dot. Replace it with the mini place.
- `mailHtml` builds mails from plain text and has no slot for the places: it needs one optional block, up to three numbers in and table cells out, tested like the rest. It also puts text on a sheet; here it stands on the board.
- The landing prototype shows the contact variant of the hosted offer. Wire both slots (`interest`, `signup`), the footer placeholders and the English page in the build. Its claims must match what version 1 does.
- `build.mjs` reads the 13 cases from `docs/import-samples/erwartung.csv`; reference date 15.03.2027.
- The PDF sample is printed by Chrome. The server's own PDF code has to redraw the places and embed the fonts.
- Under reduced motion use `transition: none`, not a tiny duration on all elements: that left stale colours in the upload place.

## Do's and Don'ts

- Do write the state word on every place.
- Do say who set an interval, and mark guide values as such.
- Do keep "bis" for a proof that is on file and "seit" for one that is overdue.
- Don't use primer red for anything but a gap.
- Don't use green, a tick or a shield for "Nachweis abgelegt".
- Don't show a percentage, a score or a fine.
- Don't draw tools, helmets or signs. The board is the only picture.
- Don't write "rechtssicher", "konform", "geprüft durch", "alle Fristen im Blick".
- Don't hard-code a colour or font outside `tokens.css` (mail and PDF mirrors in the server are the exception).
