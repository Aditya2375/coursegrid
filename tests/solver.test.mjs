import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeCourse,
  makeSection,
  makeMeeting,
  resetIds,
  parseCourses,
  defaultPrefs,
} from '../js/model.js';
import {
  meetingMask,
  sectionMask,
  sectionsClash,
  weekMetrics,
  solve,
  evaluate,
  suggestSwaps,
} from '../js/solver.js';
import { SAMPLE_TEXT, SAMPLE_PREFS } from '../js/sample.js';

/* deterministic pseudo random numbers so failures are reproducible */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCourses(random, courseCount, maxSections) {
  resetIds();
  const courses = [];
  for (let c = 0; c < courseCount; c += 1) {
    const sectionCount = 1 + Math.floor(random() * maxSections);
    const sections = [];
    for (let s = 0; s < sectionCount; s += 1) {
      const meetings = [];
      const meetingCount = 1 + Math.floor(random() * 3);
      for (let m = 0; m < meetingCount; m += 1) {
        const day = Math.floor(random() * 5);
        const startHour = 8 + Math.floor(random() * 9);
        const start = startHour * 60;
        const length = random() < 0.2 ? 120 : 55;
        meetings.push(makeMeeting(day, start, start + length, ''));
      }
      sections.push(makeSection(String.fromCharCode(65 + s), meetings));
    }
    courses.push(makeCourse('C' + c, 'Course ' + c, 3, sections));
  }
  return courses;
}

function bruteForceBest(courses, prefs) {
  let best = null;
  const chosen = [];
  function walk(index) {
    if (index === courses.length) {
      const result = evaluate(chosen.slice(), prefs);
      if (!best || result.score > best.score) best = result;
      return;
    }
    for (const section of courses[index].sections) {
      let clash = false;
      for (const other of chosen) {
        if (sectionsClash(other.section, section)) {
          clash = true;
          break;
        }
      }
      if (clash) continue;
      chosen.push({ course: courses[index], section });
      walk(index + 1);
      chosen.pop();
    }
  }
  walk(0);
  return best;
}

test('overlapping meetings on the same day clash, adjacent ones do not', () => {
  const a = makeSection('A', [makeMeeting(0, 480, 535)]);
  const b = makeSection('B', [makeMeeting(0, 500, 555)]);
  const c = makeSection('C', [makeMeeting(0, 535, 590)]);
  const d = makeSection('D', [makeMeeting(1, 480, 535)]);
  assert.equal(sectionsClash(a, b), true);
  assert.equal(sectionsClash(a, c), false);
  assert.equal(sectionsClash(a, d), false);
  assert.equal(sectionsClash(b, c), true);
});

test('masks are symmetric and cover exactly the meeting minutes', () => {
  const section = makeSection('A', [makeMeeting(2, 540, 600)]);
  const mask = sectionMask(section);
  assert.equal(mask & mask, mask);
  const bits = mask.toString(2).replace(/0/g, '').length;
  assert.equal(bits, (600 - 540) / 5);
  assert.equal(meetingMask(makeMeeting(2, 540, 540)), 0n);
});

test('week metrics count gaps, days and early starts', () => {
  resetIds();
  const a = makeCourse('A', 'A', 3, [
    makeSection('A', [makeMeeting(0, 480, 535), makeMeeting(0, 660, 715)]),
  ]);
  const b = makeCourse('B', 'B', 3, [makeSection('A', [makeMeeting(2, 540, 595)])]);
  const picks = [
    { course: a, section: a.sections[0] },
    { course: b, section: b.sections[0] },
  ];
  const metrics = weekMetrics(picks, { earliest: 540, latest: 1020 });
  assert.equal(metrics.daysUsed, 2);
  assert.equal(metrics.gapMinutes, 660 - 535);
  assert.equal(metrics.longGaps, 1);
  assert.equal(metrics.earlyMinutes, 60);
  assert.deepEqual(metrics.freeDays, [1, 3, 4, 5, 6]);
  assert.equal(metrics.credits, 6);
});

test('solver finds the true optimum on random small instances', () => {
  const random = mulberry32(20261221);
  const prefs = { ...defaultPrefs(), preset: 'balanced' };
  for (let trial = 0; trial < 120; trial += 1) {
    const courses = randomCourses(random, 3 + Math.floor(random() * 3), 4);
    const exhaustive = bruteForceBest(courses, prefs);
    const result = solve(courses, prefs, { limit: 1, nodeCap: 5_000_000, budgetMs: 5000 });
    const found = result.schedules[0] || null;
    if (!exhaustive) {
      assert.equal(found, null, 'solver returned a schedule when none exists');
      continue;
    }
    assert.ok(found, 'solver missed an existing schedule');
    assert.equal(found.score, exhaustive.score, `trial ${trial}: score mismatch`);
    assert.equal(found.metrics.gapMinutes, exhaustive.metrics.gapMinutes);
    assert.equal(found.metrics.daysUsed, exhaustive.metrics.daysUsed);
  }
});

test('solver never returns a clashing timetable', () => {
  const random = mulberry32(7);
  for (let trial = 0; trial < 40; trial += 1) {
    const courses = randomCourses(random, 4, 4);
    const { schedules } = solve(courses, defaultPrefs(), { limit: 12 });
    for (const schedule of schedules) {
      const chosen = schedule.picks;
      assert.equal(new Set(chosen.map((p) => p.course.id)).size, courses.length);
      for (let i = 0; i < chosen.length; i += 1) {
        for (let j = i + 1; j < chosen.length; j += 1) {
          assert.equal(
            sectionsClash(chosen[i].section, chosen[j].section),
            false,
            `clash between ${chosen[i].course.code} and ${chosen[j].course.code}`
          );
        }
      }
    }
  }
});

test('schedules come back sorted by score, best first', () => {
  const { courses } = parseCourses(SAMPLE_TEXT);
  const { schedules } = solve(courses, SAMPLE_PREFS, { limit: 20 });
  assert.ok(schedules.length > 1);
  for (let i = 1; i < schedules.length; i += 1) {
    assert.ok(schedules[i - 1].score >= schedules[i].score);
  }
});

test('the credit window is respected', () => {
  const { courses } = parseCourses(SAMPLE_TEXT);
  const prefs = { ...SAMPLE_PREFS, minCredits: 20, maxCredits: 24 };
  const { schedules } = solve(courses, prefs, { limit: 10 });
  assert.ok(schedules.length > 0);
  for (const schedule of schedules) {
    assert.ok(schedule.metrics.credits >= 20, 'credits below the floor');
    assert.ok(schedule.metrics.credits <= 24, 'credits above the ceiling');
  }
});

test('an impossible credit window returns nothing instead of a wrong answer', () => {
  const { courses } = parseCourses(SAMPLE_TEXT);
  const { schedules } = solve(courses, { ...SAMPLE_PREFS, minCredits: 60 }, { limit: 5 });
  assert.equal(schedules.length, 0);
});

test('a course with no sections is reported, not silently dropped', () => {
  resetIds();
  const good = makeCourse('A', 'A', 3, [makeSection('A', [makeMeeting(0, 480, 535)])]);
  const empty = makeCourse('B', 'B', 3, []);
  const { schedules, unplaceable } = solve([good, empty], defaultPrefs(), { limit: 3 });
  assert.equal(schedules.length, 1);
  assert.equal(unplaceable.length, 1);
  assert.equal(unplaceable[0].code, 'B');
});

test('swap suggestions only offer conflict-free, better timetables', () => {
  const { courses } = parseCourses(SAMPLE_TEXT);
  const { schedules } = solve(courses, SAMPLE_PREFS, { limit: 5 });
  const chosen = schedules[schedules.length - 1];
  const { current, suggestions } = suggestSwaps(courses, chosen.picks, SAMPLE_PREFS, { limit: 5 });
  for (const suggestion of suggestions) {
    assert.ok(suggestion.gain > 0);
    assert.ok(suggestion.score > current.score);
    assert.notEqual(suggestion.from.id, suggestion.to.id);
  }
});

test('solving the sample semester stays fast', () => {
  const { courses } = parseCourses(SAMPLE_TEXT);
  const started = Date.now();
  const { schedules, stats } = solve(courses, SAMPLE_PREFS, { limit: 20 });
  const elapsed = Date.now() - started;
  assert.ok(schedules.length > 0);
  assert.ok(stats.totalCombinations > 10000, 'sample should offer real choice');
  assert.ok(elapsed < 1500, `took ${elapsed}ms`);
});
