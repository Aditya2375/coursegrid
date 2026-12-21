// Coursegrid - the search engine.
//
// A timetable is one section per course. Two sections clash when their meetings
// overlap in time on the same weekday. Each section is packed into a bitmask over
// a week of 5-minute slots (7 * 288 = 2016 bits), so a clash test is one AND.
//
// The search is a depth-first enumeration over courses ordered most-constrained
// first, with a running occupancy mask. It prunes branches that clash, that
// break a locked section, or that cannot reach the credit window. Every complete
// assignment is scored; the best K are kept in a bounded list.
//
// Everything here is pure and synchronous, so the same code runs in the browser
// and in the test suite.

import { SLOT_MINUTES, SLOTS_PER_DAY, PRESETS } from './model.js';

export const DAYS_IN_WEEK = 7;

export function meetingMask(meeting) {
  const startSlot = Math.floor(meeting.start / SLOT_MINUTES);
  const endSlot = Math.ceil(meeting.end / SLOT_MINUTES);
  if (endSlot <= startSlot) return 0n;
  const base = meeting.day * SLOTS_PER_DAY;
  let mask = 0n;
  for (let slot = startSlot; slot < endSlot; slot += 1) {
    mask |= 1n << BigInt(base + slot);
  }
  return mask;
}

export function sectionMask(section) {
  let mask = 0n;
  for (const meeting of section.meetings) {
    mask |= meetingMask(meeting);
  }
  return mask;
}

export function sectionsClash(a, b) {
  return (sectionMask(a) & sectionMask(b)) !== 0n;
}

/* ---------- metrics ---------- */

export function weekMetrics(picks, prefs = {}) {
  const perDay = Array.from({ length: DAYS_IN_WEEK }, () => []);
  let credits = 0;
  let classMinutes = 0;

  for (const pick of picks) {
    credits += Number(pick.course.credits) || 0;
    for (const meeting of pick.section.meetings) {
      perDay[meeting.day].push(meeting);
      classMinutes += Math.max(0, meeting.end - meeting.start);
    }
  }

  const days = [];
  let gapMinutes = 0;
  let longGaps = 0;
  let earlyMinutes = 0;
  let lateMinutes = 0;
  let daysUsed = 0;

  for (let day = 0; day < DAYS_IN_WEEK; day += 1) {
    const meetings = perDay[day].slice().sort((a, b) => a.start - b.start || a.end - b.end);
    if (meetings.length === 0) {
      days.push({ day, count: 0, first: null, last: null, gaps: [], minutes: 0 });
      continue;
    }
    daysUsed += 1;
    let first = meetings[0].start;
    let last = meetings[0].end;
    let cursor = meetings[0].end;
    const gaps = [];
    let minutes = 0;
    for (const meeting of meetings) {
      minutes += Math.max(0, meeting.end - meeting.start);
      if (meeting.start > cursor) {
        const gap = meeting.start - cursor;
        gaps.push(gap);
        gapMinutes += gap;
        if (gap >= 90) longGaps += 1;
      }
      cursor = Math.max(cursor, meeting.end);
      first = Math.min(first, meeting.start);
      last = Math.max(last, meeting.end);
    }
    if (Number.isFinite(prefs.earliest)) earlyMinutes += Math.max(0, prefs.earliest - first);
    if (Number.isFinite(prefs.latest)) lateMinutes += Math.max(0, last - prefs.latest);
    days.push({ day, count: meetings.length, first, last, gaps, minutes, meetings });
  }

  const freeDays = days.filter((d) => d.count === 0).map((d) => d.day);
  const longestGap = days.reduce((max, d) => Math.max(max, ...(d.gaps.length ? d.gaps : [0])), 0);

  return {
    credits,
    classMinutes,
    gapMinutes,
    longGaps,
    daysUsed,
    earlyMinutes,
    lateMinutes,
    longestGap,
    freeDays,
    days,
  };
}

export function scoreMetrics(metrics, picks, prefs = {}) {
  const preset = PRESETS[prefs.preset] || PRESETS.balanced;
  const w = preset.weights;
  let preferenceBonus = 0;
  let optionalBonus = 0;
  for (const pick of picks) {
    preferenceBonus += (Number(pick.section.preference) || 0) * 150;
    if (pick.course.optional) optionalBonus += 320;
  }

  const freeDayBreach = metrics.days.filter(
    (d) => d.count > 0 && (prefs.freeDays || []).includes(d.day)
  ).length;

  const BASE = 5000;
  const penalty =
    metrics.gapMinutes * w.gap +
    metrics.daysUsed * w.day +
    metrics.earlyMinutes * w.early +
    metrics.lateMinutes * w.late +
    metrics.longGaps * w.longGap +
    freeDayBreach * w.day * 1.5;

  return {
    score: Math.round(BASE + preferenceBonus + optionalBonus - penalty),
    breakdown: {
      base: BASE,
      gap: Math.round(metrics.gapMinutes * w.gap),
      days: Math.round(metrics.daysUsed * w.day),
      early: Math.round(metrics.earlyMinutes * w.early),
      late: Math.round(metrics.lateMinutes * w.late),
      longGaps: Math.round(metrics.longGaps * w.longGap),
      freeDays: Math.round(freeDayBreach * w.day * 1.5),
      preference: preferenceBonus,
      optional: optionalBonus,
    },
  };
}

export function evaluate(picks, prefs = {}) {
  const metrics = weekMetrics(picks, prefs);
  const { score, breakdown } = scoreMetrics(metrics, picks, prefs);
  return { picks, score, breakdown, metrics };
}

/* ---------- search ---------- */

function insertBounded(list, item, limit) {
  if (list.length >= limit && item.score <= list[list.length - 1].score) return;
  let index = list.length;
  while (index > 0 && list[index - 1].score < item.score) index -= 1;
  list.splice(index, 0, item);
  if (list.length > limit) list.pop();
}

export function solve(courses, prefs = {}, options = {}) {
  const limit = options.limit || 24;
  const nodeCap = options.nodeCap || 3_000_000;
  const budgetMs = options.budgetMs || 400;
  const started = now();

  const usable = courses.filter((c) => c.sections.length > 0);
  const unplaceable = courses
    .filter((c) => c.sections.length === 0)
    .map((c) => ({ code: c.code, reason: 'no sections entered' }));

  const minCredits = Number(prefs.minCredits) || 0;
  const maxCredits = Number(prefs.maxCredits) || 0;

  const sectionsByCourse = usable.map((course) => {
    const sections = course.sections
      .map((section) => ({ section, mask: sectionMask(section) }))
      .sort((a, b) => (b.section.preference || 0) - (a.section.preference || 0));
    return { course, sections };
  });

  // Most constrained first: fewest sections, then heaviest contact load.
  sectionsByCourse.sort((a, b) => {
    if (a.sections.length !== b.sections.length) return a.sections.length - b.sections.length;
    const loadA = a.sections[0].section.meetings.length;
    const loadB = b.sections[0].section.meetings.length;
    return loadB - loadA;
  });

  const suffixMaxCredits = new Array(sectionsByCourse.length + 1).fill(0);
  for (let i = sectionsByCourse.length - 1; i >= 0; i -= 1) {
    suffixMaxCredits[i] = suffixMaxCredits[i + 1] + (Number(sectionsByCourse[i].course.credits) || 0);
  }

  const best = [];
  let visited = 0;
  let leaves = 0;
  let truncated = false;
  const chosen = new Array(sectionsByCourse.length);

  function dfs(index, mask, credits) {
    if (truncated) return;
    visited += 1;
    if ((visited & 1023) === 0) {
      if (visited > nodeCap || now() - started > budgetMs) {
        truncated = true;
        return;
      }
    }

    if (maxCredits > 0 && credits > maxCredits) return;
    if (maxCredits > 0 && credits + suffixMaxCredits[index] < minCredits) return;

    if (index === sectionsByCourse.length) {
      if (minCredits > 0 && credits < minCredits) return;
      leaves += 1;
      const picks = chosen
        .filter(Boolean)
        .map((entry) => ({ course: entry.course, section: entry.section }));
      const result = evaluate(picks, prefs);
      insertBounded(best, result, limit);
      return;
    }

    const entry = sectionsByCourse[index];
    let placed = 0;
    for (const candidate of entry.sections) {
      if ((candidate.mask & mask) !== 0n) continue;
      chosen[index] = { course: entry.course, section: candidate.section };
      placed += 1;
      dfs(index + 1, mask | candidate.mask, credits + (Number(entry.course.credits) || 0));
      if (truncated) return;
    }
    chosen[index] = null;
    if (entry.course.optional && credits + suffixMaxCredits[index + 1] >= minCredits) {
      // Leaving an optional course out is a legitimate answer, not a failure.
      dfs(index + 1, mask, credits);
      if (truncated) return;
    }
    if (placed === 0) {
      unplaceable.push({
        code: entry.course.code,
        reason: entry.course.optional
          ? 'every section clashes, so it was left out'
          : 'every section clashes with the sections chosen before it',
      });
    }
  }

  dfs(0, 0n, 0);

  return {
    schedules: best,
    stats: {
      visited,
      leaves,
      truncated,
      ms: Math.round((now() - started) * 10) / 10,
      courses: usable.length,
      totalCombinations: sectionsByCourse.reduce((product, entry) => product * entry.sections.length, 1),
    },
    unplaceable,
  };
}

/* ---------- what-if: single-section swaps on a chosen timetable ---------- */

export function suggestSwaps(courses, picks, prefs = {}, options = {}) {
  const limit = options.limit || 5;
  const byCourse = new Map(courses.map((c) => [c.id, c]));
  const current = evaluate(picks, prefs);
  const results = [];

  for (const pick of picks) {
    const course = byCourse.get(pick.course.id);
    if (!course) continue;
    const others = picks.filter((p) => p.course.id !== course.id);
    let occupancy = 0n;
    for (const other of others) occupancy |= sectionMask(other.section);

    for (const section of course.sections) {
      if (section.id === pick.section.id) continue;
      if ((sectionMask(section) & occupancy) !== 0n) continue;
      const candidate = [...others, { course, section }];
      const scored = evaluate(candidate, prefs);
      if (scored.score > current.score + 1) {
        results.push({
          course,
          from: pick.section,
          to: section,
          score: scored.score,
          gain: scored.score - current.score,
          metrics: scored.metrics,
        });
      }
    }
  }

  results.sort((a, b) => b.gain - a.gain);
  return { current, suggestions: results.slice(0, limit) };
}

/* ---------- helpers ---------- */

function now() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  return Date.now();
}

export function describeConflict(courseA, courseB) {
  const clashes = [];
  for (const sa of courseA.sections) {
    for (const sb of courseB.sections) {
      if (sectionsClash(sa, sb)) clashes.push({ a: sa, b: sb });
    }
  }
  return clashes;
}
