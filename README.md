<img src="icon.png" width="112" alt="Session Manager icon">

# Session Manager

**Stay on track, and know what your time is worth.**

Music work expands to fill the time you give it. An hour goes on one snare, the vocal gets rushed, and a fee that looked good on Monday is worth half as much an hour by Friday.

Session Manager is a LUNA Add On from auricle audio that keeps both in view: the work left to do, and what the work is paying you. Plan the session in stages, press Play, and get on with the music. When you finish, you have a clear record of where the time went and what you earned for it.

It is for mix engineers, producers, songwriters and recording engineers.

![Session Manager's Timeline](screenshot.png)

## Keep the session moving

- **See the whole session.** Each stage is a block on the Timeline, and longer stages get taller blocks. They fill with colour as you work, so you can see how far you have come and what is left.
- **Start from a template.** Mixing, songwriting, producing and recording are ready to load. Change them, or build your own with as many stages as you like.
- **Decide when time is up.** Session Manager asks whether the stage is done. Tick it off, or choose "I need more time" for another 15 minutes. If LUNA is recording, it waits until you stop.
- **Close the window.** The clock keeps counting, and the window comes back when a stage runs out.

## Keep the money in perspective

- **Add the project fee.** Your hourly rate stays on screen and changes as the hours do.
- **See what extra time costs.** When a stage runs out, you see what 15 more minutes would do to your rate before you decide.
- **Compare with your usual rate.** See whether the project pays above or below what you normally charge.
- **Count free labour too.** Working for nothing is your call. The report shows the hours you gave and what they would have cost at your usual rate.

## Finish with a report

Save a PDF with planned against actual time for every stage, the extra time you asked for, how long you spent playing and recording in LUNA, and how many edits you made. If the project is paid, it breaks the fee down per project, per day and per hour. You can leave the pay out before you share it.

Use it to quote the next job from real numbers.

## Install

1. Download `auricle-session-manager.lunaaddon` from [Releases](https://github.com/billycrabbe/auricle-session-manager/releases/latest).
2. Open it, and LUNA installs it.
3. Open Session Manager from LUNA's Add Ons.

Needs LUNA 3.1.2 or later. Your progress is saved in the LUNA session, and nothing leaves your computer.

## Work on it

`npm install`, `npm test`, `npm run serve` (add `?engine=mock` to the address to run without LUNA), `npm run pack`.

`logic.js` holds the rules, `store.js` the saving, `report.js` the PDF and `main.js` the page. `python3 design/make_icon.py icon.png` redraws the icon (needs Pillow and NumPy).
