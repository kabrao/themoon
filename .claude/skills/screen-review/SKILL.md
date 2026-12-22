---
name: screen-review
description: Review or improve TheMoon's UI by judging whole screens first (empty space, layout, usability, picture quality). Use for any UI review, critique, redesign or "make it look better" ask.
---

# Screen review

Judge a screen the way a person meets it: all of it, at real size, while trying to do something. Fix the biggest thing, look again, repeat.

Why this exists: earlier rounds wrote long lists (4 px gaps, half-pixel text) and debated them for hours, and Kabra saw no difference. They judged a demo full of friends, at double sharpness, which hides empty space and jagged pictures. Studies of AI design critics say the same: without direction only about 13% of their comments held up (UICrit, 2024), and arguing for three rounds did no better than not arguing (WiserUI, 2025).

## 1. See what the person sees

Take fresh screenshots of the running app (`/mnt/project-files/ui-review/demo-kit/`, see its README):

- **Two accounts:** the quiet one (2 friends, 1 space, few messages: today's real site) and the busy one.
- **Real windows:** 1920x1080, 2560x1440 and 1280x800 at pixel ratio 1, and a 390x844 phone.
- **Pictures at 1:1:** crop a piece of every picture (sky, moon, avatars, banners) and enlarge it without smoothing. Look for jagged edges, speckle, smears and blocks. Check the file's real size against the size it's drawn at.

The least that counts: home, a chat, a room and a DM get every size and both accounts. A popup, settings page or sign-in page gets 1920x1080 and the phone, once empty or nearly empty and once full. Say which ones you skipped.

Look at every image yourself. Code and measurements explain a problem; they don't find it.

## 2. Judge the whole screen, in this order

Go down the levels in order, and rank what you find the same way: a Job problem always beats a Finish problem. Fix the highest one on a screen before touching anything below it.

1. **Job.** Say in one line what someone came here to do. Can they do it at once? Count the clicks to the next likely thing (another chat, a call, a friend). Going back home to move on is a failure.
2. **Space.** Squint, or shrink the shot to 300 px. Name each large empty area and say what it does for the person. "Breathing room" is a fair answer around a thing, not for half a window. Wide windows should show *more* (a list beside the chat, details beside the list), not the same column with bigger margins. For a popup or panel, judge the space inside it, not the page around it: is it mostly blank, or does it make you scroll past things nobody uses to reach the one you came for?
3. **Order.** Where does the eye land first, second, third? Is that the order of importance? Does the same name or sentence appear twice or more? Is something rare or dangerous (block, delete) as loud as something used daily? Long forms for rare jobs should wait behind one "Change" button.
4. **Structure.** Draw the left and right edges of every block. Few shared lines looks clean, many looks messy. Count the bars above the content.
5. **Finish.** Picture quality, contrast, then spacing and small details.

## 3. Report at most five problems per screen

Each one needs all four, or drop it:

- what a person would say about it, in their words
- where it is, on a named screenshot
- the change, as a layout or behavior, not "improve spacing"
- how the screen will look different from two metres away

If nobody would notice the change in a side-by-side shot, it's not a finding. Put such things on one line at the end, called "while I'm there".

Don't invent praise or problems. If a screen is good, say so and move on.

## 4. Fix, then compare

- Take the biggest problem across all screens, not the easiest.
- Build it, take the same shots, and put before and after side by side at the same size.
- Ask one fresh reviewer who doesn't know which is which: "which would you rather use, and why?" Swap the order for a second one, because AI judges lean toward a position. If they don't clearly pick the new one, the change isn't done.
- One critic and one round. No debates.
- Check both accounts, all sizes and all three themes before calling it finished.

## TheMoon's own limits

- Read `DESIGN.md`. Nothing that looks like Discord (icon rail, # names, its words), nothing cartoonish or flashy.
- Only what the app really knows: no made-up numbers, activity or friends to fill a gap. Filling space means useful content, or a layout that needs less of it.
- A cloud machine has no graphics card, so it can't judge how smooth motion is. Say that instead of guessing.
