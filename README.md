# Coursegrid

A semester timetable builder. You enter your courses and the sections offered for each one;
Coursegrid searches every conflict-free combination, scores each one, and shows you the week that
fits your life instead of just the week that fits the timetable.

Live: https://coursegrid-nine.vercel.app

## The problem

Registration season gives you a list of sections and no way to think about them. Ten courses with
three or four sections each is a million possible weeks, almost all of them broken by a clash. The
ones that survive are not equal: some leave you on campus five days with two-hour holes, some stack
everything into three days. Picking by hand means you never see the option you would have wanted.

## What it does

- Every conflict-free combination is enumerated, not sampled.
- Each one is scored on gap time, days on campus, early starts, late finishes, long dead blocks,
  preferred sections, and the days you asked to keep free.
- Four ranking presets (balanced, fewest days, least dead time, human hours) change the weights.
- Optional courses can be left out when they cannot fit, and the result says which ones were left out.
- Lock a section you have already been assigned; star a section you prefer.
- Export the chosen week as an `.ics` calendar file, share it as a link, or print it.
- Everything runs in the browser. No account, no server, no API key, no tracking.

## How the search works

Each section is packed into a bitmask over a week of five-minute slots: 7 days x 288 slots = 2016
bits, held in a single `BigInt`. Two sections clash when the bitwise AND of their masks is non-zero,
so a conflict test is one instruction rather than a loop.

The search orders courses most-constrained first (fewest sections, then heaviest contact load) and
walks them depth-first with a running occupancy mask, pruning any section that clashes with what is
already placed. Optional courses add a skip branch. A credit floor prunes branches that can no longer
reach it. Every complete assignment is scored, and a bounded insertion list keeps the best 24 without
sorting the whole space.

On the bundled ten-course sample the search covers 165,888 raw combinations and finishes in about
15 ms in a browser.

### Scoring

```
score = 5000
      + 150 * preferred sections used
      + 320 * optional courses included
      - w_gap     * minutes of gap between classes
      - w_day     * days on campus
      - w_early   * minutes before your earliest start
      - w_late    * minutes after your latest finish
      - w_long    * dead blocks of 90 minutes or more
      - 1.5*w_day * days you asked to keep free that have classes
```

The weights `w_*` come from the selected preset. The breakdown is shown on every result, so the
ranking is never a black box.

## Running it

Static files, no build step:

```
python3 -m http.server 8000
# open http://localhost:8000
```

Tests (Node 18+, no dependencies):

```
node --test tests/*.test.mjs
```

The suite covers the parser, calendar export, share-link encoding, conflict detection, gap and day
metrics, and the solver itself. The solver is checked against an independent brute-force
implementation on 120 random instances, and every returned timetable is verified clash-free.

## Layout

```
index.html          the page shell
styles.css          all styling, including print rules
js/model.js         data model, paste parser, ICS export, share links
js/solver.js        bitmask conflicts, metrics, scoring, search, swap suggestions
js/ui.js            rendering and interaction
js/sample.js        the sample semester
tests/              node:test suites
```

## Limits

- Room capacity, instructor preferences and department rules are not modelled.
- The search caps itself at 3,000,000 visited nodes or 400 ms; it says so when that happens.
- Shared links carry the whole timetable in the URL fragment, so very large timetables make long
  links.

## License

MIT. See LICENSE.
