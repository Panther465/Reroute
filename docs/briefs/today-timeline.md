# Today's timeline: where you are, at a glance (December 2026)

The owner's words: "the timeline UI of Today, I want it to auto scroll to the part of the schedule where we are, when
the app opens. And where is Rico. It should be a little highlighted part or a little zoomed part. I have a problem
understanding the timeline, it's confusing actually."

Looked at on the demo day (Bengaluru) at 08:30, 09:40, 10:30 and 11:08, at 1280 px and at 360 px with the phone's 130%
text, in light and dark, with reduced motion. Before and after pictures: `.claude/shots/compare/` in the worktree.

## What was confusing, and what changed

| Before | After |
|---|---|
| **The app opened at the top.** On a laptop the timeline started below the first screen (header, cards); on a phone it was two or three screens down. You had to hunt for where you were. | **Today scrolls to where you are when it opens.** The stop that matters now lands a little above the middle of the screen, between the top bar and Running late / Mark done, so the way that led there shows above it. Smoothly, or in one jump with reduced motion. |
| **"Now" in the wrong place.** On the way to the meeting, the yellow "Now 09:40" line sat *under* "10:00 Meeting", so the time column read 10:00, then 09:40. Before leaving, "08:50 Hotel" came first and "Now 08:30" under it. | **One "you are here" block.** The stop that matters now is raised: a white block with a yellow edge, its badge a size larger, its name a size larger. Its first line says **Now 10:30** when you're there, or **Next** with "Leave at 08:50" or "Arrive 09:50" when you're waiting to leave or on the way. The separate Now line is gone, so the times read in order. |
| **"Travelled" while still travelling.** The leg you were riding said "Travelled, about 1 h, ₹70" and was drawn all grey, with the moving marker on it. | **"On the way, arrive 09:50"**, and the line is grey only as far as you've come (the marker shows where), coloured ahead. |
| **Nothing stood out.** The current stop was a yellow ring on a 40 px icon, the same size and weight as every other row, plus small "On the way" / "You've left" words beside titles. | **One highlight, nothing else bold.** Past stops are quieter: grey name, grey badge with a small green tick and "Done". Later stops stay plain. The "On the way" / "You've left" words went (the block and the leg say it). |
| **Stops and travel looked alike.** Each leg's "Metro, then shared auto" was bold, as bold as a stop's name. | **Stop names are the only bold names.** A leg says how in plain grey, then **Leave 11:05** (the one bold fact), how long and the fare. |
| **"Where is Rico?"** He stood at the end of the Now line, which was off the screen when the app opened and in the wrong place in the day. | **Rico stands on the block's first line**, at its end: on the stop that matters now, and in view when Today opens. He moves with it when the day moves on. |

## How it behaves

- **Which stop** (`frontend/src/lib/timelineFocus.ts`): at a stop (arrived, under way, or past its end and not
  marked done) it's that stop, "Now". On the way, it's the stop you're travelling to, "Next". With nothing under way
  (still at the hotel, or a stop marked done and not left yet), it's the next stop, "Next". When the day is over, the
  last stop.
- **Scrolling** (`frontend/src/lib/scrollToNow.ts`): once when Today opens, and again only for another day (switching
  trip or date) or when the app comes back after 3 minutes or more away (a phone resumes the app rather than reloading
  it). It never scrolls after you've scrolled, tapped or pressed a key; not if the page opened scrolled already (Back
  puts you where you were); not if the stop is already in full view; and not on a refresh or poll after the first 5
  seconds. A saved copy of the day replaced by the server's in those seconds gets another look.
- The block glides to the next stop when you mark one done (400 ms; at once with reduced motion). In the last 10
  minutes before leaving, the next stop's badge pulses, as the Now station's did.

## Left as it was

- The facts line wording ("Until 11:00, fixed start", "Until 14:55, open till 16:00") is shared with Plan and the
  task sheet, which the calm UI pass just settled.
- On a reload in the same browser tab, React Router puts back the remembered scroll position a moment after Today
  has scrolled; Today then scrolls back to the stop once. A fresh start of the app has no remembered position.
