# User guide

[Deutsch](anleitung.md)

For businesses with few employees in Germany that want to keep their occupational-safety records in one place. Words in bold are written exactly like this in the app. You can try everything in the [demo](https://openarbeitsschutz.saas-killer.com/app/anmelden) first; please enter no real data there. The demo takes no files of your own, it has invented samples instead. How to install OpenArbeitsschutz on a server is in [operations.md](operations.md) (German). Lists, inspection sheets and the folder are printed in German.

The app does not find hazards for you. The free programs of the statutory accident insurers do that better, because they know your trade. Start there and file the result here. More in [Limits and sources](grenzen-und-quellen.md#in-english).

## What you see at a glance

Think of a tool wall where the outline of every tool is painted on. Here every instruction and every inspection has its place. A sheet covers it once date **and** proof are there. Rust red means that something is missing. The word always stands beside it.

| Word | What it means | What you do |
|---|---|---|
| **proof on file** | Date and paper are there | Nothing |
| **due soon** | The day is within the next 30 days | Plan a date |
| **overdue** | The day has passed | Catch up and enter it |
| **signature missing** | Nobody has seen this signature on the list yet | Look at the list, tick the signature |
| **proof missing** | The day is there, the paper is not | File a photo or PDF |
| **date unclear** | Your list only said "yes", for example | Find the day and enter it |
| **defect open** | An inspection found something | Have it repaired and enter that |
| **set the interval** | Nobody has said how often | Enter interval and source |
| **before work starts** | The person has not started yet | Instruct before the first day |
| **not entered** | There is nothing about this at all | Enter or plan it |

## 1. Setting up

The **Overview** leads you through the first steps. Each of them can wait.

1. **Settings → Business:** choose your accident insurer, usually a Berufsgenossenschaft. The first save creates five topics, for example general instruction. Under **Weekly mail** you say who gets the e-mail and who is the deputy.
2. **Settings → Supervision:** enter who supports you as occupational physician and safety specialist, and file the paper. First aiders are here too. Under **Kept elsewhere** you note where the first-aid log, the register of check-ups and the register of hazardous substances are. Their contents do not belong in the app.
3. **Settings → Topics and intervals:** every interval says who set it: statute, accident insurer, guide value or you. Some values are stored for the insurers VBG, BGN and BGW. For every other insurer you enter value and source yourself with **Set a new interval**. You also add activities here, for example kitchen or warehouse. An activity brings its topics to everybody who does it.
4. **Employees and equipment:** from a list (section 2) or by hand with **New person** and **New equipment**.
5. **Settings → Accounts:** **Create account** brings others in. The role **Leitung** (management) may do everything. **Erfassung** (data entry) enters instructions and inspections. **Lesezugriff** (read access) only looks and gets no birth dates, for example for the outside safety specialist. Role names are in German. Employees need no account.
6. **Settings → Security:** set up a second factor, most easily with **Add passkey**. It is not required but strongly recommended. If you use an authenticator app, keep the recovery codes away from your phone.

If you have a works council, involve it before you start. Tell the employees what is stored; a [template](muster-information-beschaeftigte.md) in German is included.

## 2. Taking over a list you already have

Under **Employees**, **Import existing records** takes you there. The app reads XLSX and CSV, at most 5 MB, 2,000 rows and 100 columns.

> We have tested this only with lists we invented. So compare the preview with your own file.

1. Say what is in the list: employees or equipment. Then choose the file.
2. You see a preview. Nothing has been entered yet. Under **Columns** you can change what goes where. Columns without a field are not stored.
3. **Is this the same person?** appears when a name already exists. The app never decides this itself.
4. **We could not read this** shows cells that are left out. The rest of the row is taken over.
5. **Take over as shown** enters everything. After that the entries say "proof missing" or "signature missing", because a list is not a proof.

**Take it back** removes everything the list has created. This works as long as nobody has worked with the entries. A preview nobody takes over is deleted after 14 days.

Under 18, instruction is due every six months. For this the app needs the date of birth; without it, it counts as for adults.

## 3. Every week

On Mondays the weekly mail brings three numbers and a link, without names, as long as something is open. In the app the overview has four groups: **Now**, **To clarify**, **In the next 30 days** and **On file**. Each row names the next step.

Below that, **Not entered** lists what there is no information about at all. So a short list does not mean that everything is there.

## 4. An instruction

1. **Instructions → Plan an instruction:** topic, day and people. Ticked is whoever still has something open. **Create the date**.
2. **Print the list** and have it signed.
3. Tick who was there and choose **Enter as held**. Whoever was missing stays open. **Plan a second date** sets the next day at once.
4. Under **Photo of the signed list** you file the sheet. Then tick whose signature you see on it and choose **Save the signatures**.

If several days are on one sheet, file it once under **One list for several days**. A course, for example first aid, goes in with **Enter a certificate**.

For hazardous substances the app asks for the content and whether the instruction was given in person. If the entry comes from your list, add both with **Correct the entry**.

Keep the signed sheet. We found no source that settles whether a photo alone is enough for hazardous substances.

## 5. An inspection

1. Open the piece under **Equipment**. **Add an inspection** says what is inspected. One piece can have several inspections.
2. **Set the interval:** for most equipment the business decides itself how often, and writes down the reason.
3. **Enter an inspection:** day, result and name of the inspector. **File the inspection report** adds the report.
4. A defect stays open, even after a later good inspection, until you choose **Defect repaired** and say what was done.

**Print the inspection sheet** gives you an empty sheet for everything that is due. When a piece is gone, choose **Retire**; the reports stay.

For cranes, liquid gas plants, stage machinery and installations needing supervision there is a box to tick on the equipment. The app then counts the next interval from the old day, even if the inspection was late. For installations needing supervision it does not know the longest period: copy the day from the report.

## 6. Risk assessment and measures

Under **Risk assessment**, choose **File an assessment**. Take a **File from another tool**, or the **Own form** and enter hazards yourself. An assessment needs professional knowledge: the occupational physician and the safety specialist support you.

- **Release the version** makes it final. Nothing in it changes after that. For anything new you begin a **New version**.
- Every measure has a responsible person and a day.
- Done is not yet effective. With **Check the effect** you add whether it helped. If it did not, it stays open until a new one follows it.

## 7. Somebody starts or leaves

**New person** with the first working day and the activities. Until that day it says "before work starts". For somebody under 18, tick **Is under 18**.

When somebody leaves, choose **Enter a departure** on their page. They leave the lists after the last day; their proofs stay until the retention period ends.

## 8. When somebody wants to see papers

Under **Folder** choose the sections, then **Create PDF**. The folder also names what is missing. You cannot leave that out. DOCX and XLSX cannot be put in, they are only listed by name.

Look through the folder before you hand it over: it contains names. It can be downloaded for seven days or until the next one.

If an employee wants to know what is stored about them, the management opens **Personal data and privacy** on their page and chooses **Access report (Art. 15)**.

## 9. Tidying up and taking your data with you

**Settings → Retention** proposes what can be deleted and names the rule. Nothing is deleted until you confirm. The default is 36 months; that is a proposal, not a legal period.

**Settings → Full export** gives you all data and files as a ZIP.

## 10. With an AI assistant

Access is off. The management can switch it on under **Settings → Business**. What an assistant then reads goes to its provider, names included. It reads, plans instructions and adds tasks. It cannot hold an instruction, file proofs or release anything. How to connect it: [agents.md](agents.md#english).

## 11. When the app says no

| Message | What it means | What to do |
|---|---|---|
| "The list is too large." | More than 5 MB, 2,000 rows or 100 columns | Split it into several files |
| "This spreadsheet cannot be opened." | It has a password or the old XLS format | Save it without a password as XLSX |
| "Some questions are still open." | It is unclear whether a name is the same person | Answer every question in the preview |
| "The preview is out of date." | Somebody has entered something in the meantime | Reload the page and check again |
| "People have already worked with this list." | Something builds on the entries | Correct single entries by hand |
| "This kind of file is not possible here." | A HEIC photo or a Word document, for example | File it as PDF, JPEG or PNG |
| "At most twelve months are allowed here." | The ordinance asks for this instruction at least once a year | Enter twelve months or less |
| "This is only a model text." | Your accident insurer may not have put it into force yet | Look there and enter since when it applies |
| "A proof is on file for this entry." | An entry with a proof cannot be changed | Take the proof off first, then correct it |
| "This equipment still has an open defect." | You want to retire it | Write what happened to the defect |
| "A hazard that needs action has no measure." | No release without a measure | Add a measure |
| "This version is released and stays as it is." | What is released no longer changes | Begin a new version |
| "Access for agents is switched off." | An assistant has asked | The management decides under **Settings → Business** |
| "You do not have permission for this." | Your role may not do this | Ask the management |
| "Someone has changed this in the meantime." | Two people were at the same entry | Reload and make your change again |
| "This is locked in the demo." | Uploads, accounts and keys are off there | You need your own installation for this |

A file may have at most 20 MB, a folder at most 300 files and 150 MB. After five wrong passwords, sign-in is locked: one minute at first, then twice as long each time, one hour at most.

## 12. The words of the app

| Word | Meaning | German in the app and on paper | Name in API and MCP |
|---|---|---|---|
| **Instruction** | Somebody explains how to work safely. With day, content and participants | Unterweisung | `instructions` |
| **Topic** | An instruction or a course that repeats | Thema | `topics` |
| **Activity** | Work in the business that brings its topics along | Tätigkeit | `activities` |
| **Interval** | How often something is due, with its source | Frist | `intervals` |
| **Proof** | The paper: list, report or certificate | Nachweis | `proof` |
| **Defect** | What an inspection found | Mangel | `defect` |
| **Risk assessment** | Which hazards there are and what is done about them | Gefährdungsbeurteilung | `assessments` |
| **Measure** | What has to be done, with person and day | Maßnahme | `measures` |
| **Accident insurer** | The Berufsgenossenschaft or Unfallkasse | Unfallversicherungsträger | `insurer` |
| **Supervision** | Who supports you as physician and safety specialist | Betreuung | `care-events`, `appointments` |
| **Folder** | One PDF with everything, to show | Mappe | `folder` |

## 13. What OpenArbeitsschutz does not do

- It does not say whether your business meets its duties, and it gives no legal advice.
- It replaces neither the occupational physician nor the safety specialist.
- It brings no ready-made hazards, instruction texts or operating instructions.
- It has no register of hazardous substances, no register of check-ups, no first-aid log and no accident report.
- Nobody signs on the screen, and employees have no account.
- Medical certificates, sick notes, findings and anything about a pregnancy do not belong in it, not as a file or a note either. There is no field for them, on purpose.
- Above 20 employees further duties begin that this version does not keep.

## Something missing or unclear?

Use the **Feedback** button in the app if your installation has one, or open an [issue](https://github.com/krautdawg/openarbeitsschutz/issues/new/choose), without real names.
