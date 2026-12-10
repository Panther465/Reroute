# Calm UI: audit and design plan (December 2026)

The owner's words: "its too much cluttered and too much busy i think it need a real proper improvement". This pass
makes the web app calm and clear without losing a single feature. It builds on `ui-brief.md` (tokens, type scale, the
timeline as the signature) and changes only how loudly things speak, where they sit and how much shows at once.

Audited on the demo day (Bengaluru, demo clock 08:30 and 10:20), at 1280 px and at 360 px with the phone's 130% text,
in light mode. Screenshots: `.claude/shots/before-light/` in the calm-ui worktree.

## 1. Audit: what makes each screen busy

### Everywhere
- **Every secondary button shouts.** Secondary buttons have a 2 px ink outline, as dark as the text, so "Turn by turn",
  "Describe your day", "Add a task", "Scan a receipt", "Fill it in", "Full report", "Download CSV", "Hear Rico" and
  "Ended early? Debrief now" all compete with the one green action. On Expenses (phone) seven outlined boxes stack up.
- **Facts are drawn as pills.** A task carries three or four bordered tags ("Fixed 10:00", "1 h", "Must do", "Open till
  16:00"); every one has a border, an icon or a fill. "Must do" repeats on every task of the demo day, so it says nothing.
- **"Now" is said three times.** A yellow ring on the station, a yellow "You're here" tag, and the yellow Now bar.
- **No steady rhythm.** Gaps between sections jump between 16, 20, 32 and 40 px; cards, notes and links alternate with
  no clear grouping.
- **Rico covers content on desktop.** Off Today he walks a 560 px strip in the middle of the page, so on a 1280 px screen
  he stands on the content (on Me, beside "Hear Rico"; on Expenses, under "Add another"; on Plan, over Bookings).

### Today
- Before the Next card: the city, a "Sample trip" tag, three icon buttons (add, share, theme), the date on its own
  line, the status pill and "Why this plan?". 230 px on desktop and half the phone's first screen.
- The Next card on a phone holds a full map (≈260 px) and a big outlined "Turn by turn" button: the timeline starts on
  the second screen.
- Each leg takes five or six lines: two stacked mode pills ("Metro 45 min", "Shared auto 15 min"), "Leave 08:50",
  "About 1 h, ₹70", then "Map" and "Book a cab" on lines of their own, then "Verified".
- The phone's bottom has two bars (actions and tabs): with 130% text that is 300 of 780 px.

### Plan
- The tasks are what this screen is for, but on a phone the trip card, a demo note, two links and three headings come
  first; "Plan my day again", the one main action, is on the third screen.
- Three counts ("4 to do", "3 to do", "1 to do") and "Today" / "Tomorrow" tags beside the day headings.
- Each task row: title, time, place, then two or three tags on one or two more lines.
- "Describe your day" and "Add a task" as two full outlined buttons.

### Expenses
- A summary card with five figures ("Spent so far", "The trip will likely cost", "Still planned", "Ready to claim",
  "The office owes you"), most of them ₹0.
- "Set a budget" appears twice; "Ask Rico about my spending" is a large outlined button.
- Under the add field: "Scan a receipt" and "Fill it in" stacked as big outlined buttons, then "Set a budget",
  "Full report" and "Download CSV" stacked the same way.
- Each expense line: "Travel · Cash · From the plan" (middle dots, which `ui-brief.md` §14 rules out) and an
  "Estimate" pill, although the amount already says "~₹70".

### Raasta
- Close to calm. "Add a route" is a second solid green button beside "Find routes".

### Me
- One long scroll with every setting open at once: profile, wallet, four connected services (each with a "Simulated"
  tag, though the section already says all are simulated), language, theme, then the alert, chime, voice, speed,
  volume and Hey Rico controls, then the account.
- "Add money" is solid green, though nothing on Me is the main action.

### Meeting mode
- The in-meeting card is clear, but "Ended early? Debrief now" is a big outlined button under four lines of text.

### Rico's chat and Talk
- Already calm (a sheet with his face, one greeting, suggestion chips and the field; Talk is Rico, one word and three
  round buttons). Only Rico's own floating position needs changing (above).

### Sign in
- On a phone the headline fills the first screen at 130% text; the form starts below it and "Use the demo account",
  the button the demo needs, is four screens down.

## 2. Direction: "a quiet timetable"

The timeline stays the hero: the transit line, the times in their column, the yellow Now line with Rico on it.
Everything else steps back, the way a good railway timetable is calm: type and space make the hierarchy, not boxes.

1. **One loud thing per screen.** One solid green button per view: I've left / Mark done (Today), Plan my day (Plan),
   Add (Expenses), Find routes (Raasta), none on Me. Running late keeps its red outline: it is the signature action.
2. **A quiet secondary button.** 1 px `--line-strong` border on `--surface`, ink text, same 14 px radius and height.
   Tertiary stays an underlined text link. Destructive keeps 2 px red.
3. **Facts as words, states as tags.** A task's facts become one muted line with one leading icon: "Fixed 10:00, 1 h"
   or "Open till 16:00, 2 h 30 min, must do". Tags are kept for states only: Done, Late, Closes before you finish,
   Verified, Moved, Unverified, Rough estimate.
4. **Now once.** The yellow Now bar and the yellow station mean "now"; the "You're here" tag goes (its words stay for
   screen readers). Since then the Now bar became the first line of a raised "you are here" block, and Today scrolls
   to it when it opens (`today-timeline.md`).
5. **A leg in two lines.** Mode icons and the label ("Metro, then shared auto"), then "Leave 08:50, about 1 h, ₹70".
   The per-mode minutes, the map and "Book a cab" are one tap away in Leg detail; the next leg keeps "Map" and
   "Book a cab" as two small links on one line.
6. **Progressive disclosure.** Details move behind a tap where they are not needed at a glance: Me's sound and voice
   settings, Expenses' claim figures, Plan's trip details.
7. **One rhythm.** 32 px between sections (40 px on desktop), 16 px inside a group, 20 px card padding.
8. **Rico never covers content.** On Today he rides the Now line; elsewhere on a desktop he walks the whole width and
   stands in an empty gutter; on a phone he peeks above the tab bar only where nothing is drawn.

Colours, fonts, the type scale, the motion and the timeline's signature choreography stay as they are.

## 3. Screen by screen

### Today
- Header: the city (display-1) with Add and Share; under it the date / "day 1 of 2" switcher, then the status pill
  and a quiet "Why this plan?". "Sample trip" moves to Plan (the demo bar already says Demo); the theme button leaves
  the phone header (it is in Me, and in the desktop top bar).
- Next card: leave-by time, the destination, one line with the mode icons, "about 1 h, ₹70, arrive around 09:50". On
  a phone the map is a 132 px strip; "Turn by turn" becomes a quiet button.
- Timeline: facts lines, no "You're here" tag, legs in two lines, Verified kept as the one tag on a Raasta leg.
- Phone bottom: a slimmer action bar (48 px buttons, 8 px padding).

### Plan
- "Your trip": a one-line trip summary (city, dates, stay) with Edit; the demo note small and muted; "Your trips" and
  "Start a new trip" as small links.
- "Your tasks": day headings say "Today, Wednesday 14 October" in words, with one count per day. Rows: title and time
  on one line, place, then the facts line. "Add a task" as a quiet button with "Describe your day" as a link beside it.
- "Plan my day again" straight after the tasks; "Why this plan?" and the estimate note under it; Bookings below.

### Expenses
- Hero: "Spent so far ₹210", one line "Likely total for the trip ₹210", "Set a budget" once.
- "Ask Rico about my spending" as a small link with Rico's sparkle.
- Add: the field and Add, then "Scan a receipt" and "Fill it in" as two small quiet buttons on one line.
- Lines: "Travel, cash, from the plan", the "~" on the amount marks an estimate (no pill).
- Claims: "Ready to claim" and "The office owes you" here, where they are acted on; Full report and Download CSV side
  by side, quiet.

### Raasta
- "Add a route" becomes a quiet button; "Find routes" stays the one green button.

### Me
- Profile and wallet first ("Add money" quiet). Connected services without per-row "Simulated" tags.
- Language and theme side by side on desktop.
- Alerts: the two switches (sound, Rico's voice) stay; chime, voice, speed, volume and "Hear Rico" sit behind a
  "Sound and voice" disclosure, closed at first.

### Meeting mode
- "Ended early? Debrief now" becomes a quiet button; the quiet-hours note and the next leave line stay.

### Sign in
- On a phone a smaller headline (display-1) and a shorter intro, so the form starts on the first screen; "Use the
  demo account" right under the sign-in button when demo login is on.

### Desktop top bar
- The demo time and Simulate read as one quiet unit; Ask Rico keeps his face and words.

## 4. What does not change
Every feature, route, sheet and label a test or the e2e suite reads; the timeline's reroute choreography; the tokens
and the dark theme; Rico's chat and Talk screens; the a11y rules of `ui-brief.md` (48 px targets, focus rings, words
with every colour, 4.5:1 contrast).

## 5. Left for later
- Expense titles made from the plan keep a capital after the comma ("Koramangala to Jayanagar, Shared auto"): they
  are built in `backend/app/services/expenses.py`, so the fix is a backend change.
- On a phone, Today's Now line still sits just below the first screen at 08:30 with 130% text (the first stop is on
  it). Winning the last ~70 px means taking something out of the Next card; the owner approved Today as it is.
  (Done since: Today scrolls to the stop that matters now when it opens, `today-timeline.md`.)
- Rico can stand over content while a page scrolls under him (Expenses' Add, the Raasta form on a phone, a sheet's
  edge on a desktop). His walk is in his locked files (`components/roo/RicoPal.tsx`).
- The Moderator screen was changed but not seen: the demo account is not a moderator.
