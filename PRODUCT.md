# Product

<!-- impeccable:product-schema 1 -->

Facts come from the research of December 2026; rules and sources are in `openspec/changes/openarbeitsschutz-core/design.md`. No interview was possible. Inferred points are marked.

## Platform

web

## Users

- **Owner of a business with 1 to 20 people** (primary): not a safety expert, short of time, opens the app after a mail or before an inspection.
- **Office help, often part-time:** works through the list and wants no legal terms.
- **Foreman or whoever instructs:** records a group on the phone, in the workshop, perhaps with gloves and poor light (inferred).
- **Outside safety specialist or company doctor:** reads the assessment and open measures (a role that reads only the business part).
- **Employees** have no account. They sign on paper; there is no signature on a screen.

## Product Purpose

OpenArbeitsschutz (working name) keeps the safety file: supervision, risk assessment, measures, instructions, first aiders and equipment inspections. Success: for each person and machine the owner sees which proof is on file, which is missing and when the next one is due.

## Positioning

Open source (AGPL-3.0-only), self-hostable, German and English, for employers in Germany. The insurers' free tools are better at finding hazards; this app files their result and tracks the proofs. Fair claim: "In the six insurers' programs we examined we found no status per person and machine with the proof attached." Not fair: "first", "only", or any claim over GBUPilot.

## Operating Context

- Weeks between visits. The weekly mail brings people back.
- Paper beside the screen: signed lists, inspection reports, a folder in the office.
- An inspector from the state or the insurer asks to see documents.

## Capabilities and Constraints

- Built on the suite chassis. Brand lives in `tokens.css` and `brand.ts`.
- A place counts as "Nachweis abgelegt" only with date and proof. An open defect outranks every date. An unclear date stays unclear.
- Each interval shows its class (law, insurer, guide value, own decision), source and date. Insurer values live in a dated profile.
- Instruction on hazardous substances needs a hand-written signature: print, sign, photograph.
- An agent may list and prepare. It may not sign, confirm a proof, close a defect or hand over the folder.
- No diagnoses, findings, pregnancy or sickness data. Date of birth only for minors. Mails carry numbers, no names.
- Second factor optional and strongly encouraged. Demo with invented data. Hosted edition in a private fork.
- Fonts self-hosted, no external requests. Light and dark; print and PDF always light.

## Brand Commitments

- Signature: a sheet that covers its painted place.
- Colour only where something is missing.
- "Du" in all texts. English status words are fixed in DESIGN.md.
- No insurer logo or look, no claim of approval, no "rechtssicher", "konform", "geprüft".

## Evidence on Hand

None: no customers, quotes, figures or endorsements. Do not invent any. The business, people, dates and inspectors in the prototypes are invented and say so.

## Product Principles

1. What is missing shows itself.
2. A date is not a proof.
3. Unclear beats wrong.
4. Name who set the rule.
5. Say what the free tools do better.
6. One next step, one filled button per screen.

## Accessibility & Inclusion

WCAG 2.2 AA. Text 18 px, controls 48 px, state as word plus shape. Works at 360 px, with keyboard, with forced colours and on a black and white printer.
