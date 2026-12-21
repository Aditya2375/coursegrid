// Coursegrid - the interface. Plain DOM, no framework, no build step.

import {
  DAY_NAMES,
  DAY_FULL,
  PRESETS,
  defaultPrefs,
  parseCourses,
  serializeCourses,
  normalizeCourse,
  makeCourse,
  makeSection,
  makeMeeting,
  formatTime,
  formatClock,
  formatDuration,
  parseTime,
  buildIcs,
  encodeState,
  decodeState,
  totalCredits,
} from './model.js';
import { solve, evaluate, suggestSwaps } from './solver.js';
import { SAMPLE_TEXT, SAMPLE_PREFS } from './sample.js';

const STORAGE_KEY = 'coursegrid.v1';
const PALETTE = 6;

const state = {
  courses: [],
  prefs: defaultPrefs(),
  result: null,
  chosen: null,
  view: 'hero',
};

/* ---------- tiny DOM helpers ---------- */

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.hidden = true;
  }, 2600);
}

/* ---------- persistence ---------- */

function save() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ courses: state.courses, prefs: state.prefs })
    );
  } catch (err) {
    /* storage may be blocked; the app still works in memory */
  }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.courses)) return false;
    state.courses = parsed.courses.map(normalizeCourse);
    state.prefs = { ...defaultPrefs(), ...(parsed.prefs || {}) };
    return state.courses.length > 0;
  } catch (err) {
    return false;
  }
}

/* ---------- view switching ---------- */

function setView(name) {
  state.view = name;
  for (const section of $$('.view')) {
    section.hidden = section.id !== `view-${name}`;
  }
  for (const button of $$('[data-nav]')) {
    const target = button.dataset.nav;
    button.classList.toggle('is-current', target === name);
  }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  if (name === 'builder') renderBuilder();
  if (name === 'results') renderResults();
  if (name === 'plan') renderPlan();
}

/* ---------- grid ---------- */

function colorMap(picks) {
  const map = new Map();
  picks.forEach((pick, index) => map.set(pick.course.id, 'c' + (index % PALETTE)));
  return map;
}

function visibleDays(picks) {
  let last = 4;
  for (const pick of picks) {
    for (const meeting of pick.section.meetings) last = Math.max(last, meeting.day);
  }
  return last + 1;
}

function timeWindow(picks, override) {
  if (override) return override;
  let min = 24 * 60;
  let max = 0;
  for (const pick of picks) {
    for (const meeting of pick.section.meetings) {
      min = Math.min(min, meeting.start);
      max = Math.max(max, meeting.end);
    }
  }
  if (min === 24 * 60) {
    min = 8 * 60;
    max = 17 * 60;
  }
  const start = Math.max(0, Math.floor((min - 30) / 60) * 60);
  const end = Math.min(24 * 60, Math.ceil((max + 30) / 60) * 60);
  return { start, end };
}

function renderGrid(container, picks, options = {}) {
  const mini = Boolean(options.mini);
  const ppm = options.ppm || (mini ? 0.34 : 1.15);
  const colors = colorMap(picks);
  const { start, end } = timeWindow(picks, options.window);
  const days = options.days || visibleDays(picks);
  const height = Math.max(60, (end - start) * ppm);

  container.textContent = '';
  container.classList.add('grid');
  container.classList.toggle('grid-mini', mini);
  if (options.variant) container.classList.add('grid-' + options.variant);

  const head = el('div', { class: 'grid-head' }, [el('div', { class: 'grid-corner' })]);
  for (let day = 0; day < days; day += 1) {
    head.append(el('div', { class: 'grid-daylabel', text: DAY_NAMES[day] }));
  }

  const body = el('div', { class: 'grid-body' });
  body.style.height = height + 'px';

  const hours = el('div', { class: 'grid-hours' });
  const firstHour = Math.ceil(start / 60);
  const lastHour = Math.floor(end / 60);
  for (let hour = firstHour; hour <= lastHour; hour += 1) {
    const label = el('span', { text: mini ? '' : formatClock(hour * 60) });
    label.style.top = (hour * 60 - start) * ppm + 'px';
    hours.append(label);
  }
  body.append(hours);

  const freeDays = new Set(options.freeDays || []);

  for (let day = 0; day < days; day += 1) {
    const column = el('div', { class: 'grid-col' });
    column.style.setProperty('--hour', 60 * ppm + 'px');
    if (freeDays.has(day)) column.classList.add('is-free');

    for (const pick of picks) {
      for (const meeting of pick.section.meetings) {
        if (meeting.day !== day) continue;
        const block = el('div', { class: 'block ' + (colors.get(pick.course.id) || 'c0') });
        block.style.top = (meeting.start - start) * ppm + 1 + 'px';
        block.style.height = Math.max(12, (meeting.end - meeting.start) * ppm - 2) + 'px';
        block.title = `${pick.course.code} ${pick.course.title} · section ${pick.section.label} · ${formatTime(
          meeting.start
        )}-${formatTime(meeting.end)}${meeting.room ? ' · ' + meeting.room : ''}`;
        if (!mini) block.append(el('div', { class: 'block-code', text: pick.course.code }));
        if (!mini) {
          block.append(
            el('div', {
              class: 'block-meta',
              text:
                formatClock(meeting.start) +
                (meeting.room ? ' · ' + meeting.room : ''),
            })
          );
        }
        column.append(block);
      }
    }
    body.append(column);
  }

  container.append(head, body);
}

/* ---------- hero ---------- */

let heroReady = false;

function renderHero() {
  if (heroReady) return;
  heroReady = true;
  const { courses } = parseCourses(SAMPLE_TEXT);
  const { schedules, stats } = solve(courses, SAMPLE_PREFS, { limit: 1 });
  const best = schedules[0];
  if (!best) return;
  renderGrid($('#hero-grid'), best.picks, {
    mini: true,
    ppm: 0.62,
    variant: 'hero',
    days: 5,
    freeDays: best.metrics.freeDays,
  });
  $('#hero-score').textContent = `${best.metrics.daysUsed} days · ${formatDuration(best.metrics.gapMinutes)} gaps`;
  $('#stat-combos').textContent = stats.totalCombinations.toLocaleString('en-IN');
  $('#stat-valid').textContent = stats.truncated
    ? '250,000+'
    : stats.leaves.toLocaleString('en-IN');
  $('#stat-time').textContent = stats.ms + ' ms';
}

/* ---------- builder ---------- */

function renderBuilder() {
  const list = $('#course-list');
  list.textContent = '';

  for (const course of state.courses) {
    list.append(renderCourseCard(course));
  }

  $('#course-empty').hidden = state.courses.length > 0;
  renderPrefs();
  renderSummary();
}

function renderCourseCard(course) {
  const card = el('article', { class: 'course-card' });

  const head = el('div', { class: 'course-card-head' });
  const id = el('div', { class: 'course-id' }, [
    el('span', { class: 'course-code', text: course.code }),
    el('span', { class: 'course-name', text: course.title }),
  ]);
  const meta = el('div', { class: 'course-meta' }, [
    el('span', { class: 'tag', text: course.credits + ' credits' }),
    course.optional ? el('span', { class: 'tag tag-optional', text: 'optional' }) : null,
    el('span', { class: 'tag', text: course.sections.length + (course.sections.length === 1 ? ' section' : ' sections') }),
  ]);
  const left = el('div', {}, [id, meta]);
  const actions = el('div', { class: 'course-actions' }, [
    el('button', {
      type: 'button',
      class: 'btn btn-small',
      text: 'Edit',
      onclick: () => openCourseDialog(course),
    }),
    el('button', {
      type: 'button',
      class: 'btn btn-small btn-ghost',
      text: 'Remove',
      onclick: () => {
        state.courses = state.courses.filter((c) => c.id !== course.id);
        state.result = null;
        save();
        renderBuilder();
      },
    }),
  ]);
  head.append(left, actions);
  card.append(head);

  const sections = el('div', { class: 'sections' });
  for (const section of course.sections) {
    const locked = course.lockedSectionId === section.id;
    const row = el('div', { class: 'section-row' + (locked ? ' is-locked' : '') });
    row.append(el('span', { class: 'section-label', text: section.label }));

    const meetings = el('div', { class: 'meetings' });
    for (const meeting of section.meetings) {
      meetings.append(
        el('span', { class: 'meeting' }, [
          el('span', { class: 'day', text: DAY_NAMES[meeting.day] }),
          el('span', {
            text: formatClock(meeting.start) + '-' + formatClock(meeting.end),
          }),
          meeting.room ? el('span', { class: 'room', text: meeting.room }) : null,
        ])
      );
    }
    row.append(meetings);

    const tools = el('div', { class: 'section-tools' }, [
      el('button', {
        type: 'button',
        class: 'icon-btn' + (section.preference ? ' is-on' : ''),
        title: section.preference ? 'Preferred section (click to clear)' : 'Mark as preferred',
        'aria-pressed': String(Boolean(section.preference)),
        text: section.preference ? '★' : '☆',
        onclick: () => {
          section.preference = section.preference ? 0 : 1;
          save();
          renderBuilder();
        },
      }),
      el('button', {
        type: 'button',
        class: 'icon-btn' + (locked ? ' is-on' : ''),
        title: locked ? 'Locked (click to unlock)' : 'Lock this section',
        'aria-pressed': String(locked),
        text: locked ? 'Locked' : 'Lock',
        onclick: () => {
          course.lockedSectionId = locked ? null : section.id;
          save();
          renderBuilder();
        },
      }),
    ]);
    row.append(tools);
    sections.append(row);
  }
  if (course.sections.length === 0) {
    sections.append(el('p', { class: 'fine', text: 'No sections yet. Edit the course to add them.' }));
  }
  card.append(sections);
  return card;
}

function renderPrefs() {
  for (const radio of $$('input[name="preset"]')) {
    radio.checked = radio.value === state.prefs.preset;
  }
  $('#pref-earliest').value = formatTime(state.prefs.earliest);
  $('#pref-latest').value = formatTime(state.prefs.latest);
  $('#pref-mincredits').value = state.prefs.minCredits || '';
  $('#pref-weeks').value = state.prefs.weeks || 16;
  $('#pref-semester').value = state.prefs.semesterStart || '';

  const toggles = $('#pref-freedays');
  toggles.textContent = '';
  for (let day = 0; day < 6; day += 1) {
    const on = (state.prefs.freeDays || []).includes(day);
    toggles.append(
      el('button', {
        type: 'button',
        class: 'day-toggle' + (on ? ' is-on' : ''),
        'aria-pressed': String(on),
        text: DAY_NAMES[day],
        onclick: () => {
          const set = new Set(state.prefs.freeDays || []);
          if (set.has(day)) set.delete(day);
          else set.add(day);
          state.prefs.freeDays = [...set].sort();
          save();
          renderPrefs();
          renderSummary();
        },
      })
    );
  }
}

function renderSummary() {
  const summary = $('#builder-summary');
  const withSections = state.courses.filter((c) => c.sections.length > 0);
  const combos = withSections.reduce((product, c) => product * c.sections.length, 1);
  const missing = state.courses.length - withSections.length;

  summary.textContent = '';
  summary.append(
    el('div', {}, [
      el('strong', { text: String(state.courses.length) }),
      ' course' + (state.courses.length === 1 ? '' : 's') + ', ',
      el('strong', { text: String(totalCredits(state.courses)) }),
      ' credits',
    ]),
    el('div', { text: combos.toLocaleString('en-IN') + ' raw combinations before clashes' })
  );
  if (missing > 0) {
    summary.append(el('div', { text: missing + ' course(s) still have no sections' }));
  }
  const note = $('#solve-note');
  if (state.courses.length === 0) {
    note.textContent = 'Add at least one course to search.';
  } else if (withSections.length === 0) {
    note.textContent = 'Add sections to your courses first.';
  } else {
    note.textContent = '';
  }
  $('#btn-solve').disabled = withSections.length === 0;
}

/* ---------- solving ---------- */

function runSolve() {
  const usable = state.courses.filter((c) => c.sections.length > 0);
  if (usable.length === 0) {
    toast('Add a course with at least one section first.');
    return;
  }

  const courses = usable.map((course) => {
    const locked = course.lockedSectionId;
    return {
      ...course,
      sections: locked ? course.sections.filter((s) => s.id === locked) : course.sections,
    };
  });

  const result = solve(courses, state.prefs, { limit: 24 });
  state.result = result;
  state.chosen = result.schedules[0] || null;
  setView('results');
}

function renderResults() {
  const list = $('#results-list');
  list.textContent = '';
  const empty = $('#results-empty');
  const result = state.result;

  if (!result) {
    $('#results-title').textContent = 'Schedules';
    $('#results-sub').textContent = 'Nothing searched yet. Set your courses and preferences, then run the search.';
    empty.hidden = false;
    empty.querySelector('h2').textContent = 'No search yet';
    $('#results-empty-note').textContent = 'Your courses are saved. Go back, adjust what matters, and search again.';
    return;
  }

  const { schedules, stats, unplaceable } = result;
  $('#results-title').textContent =
    schedules.length === 0
      ? 'No valid timetable'
      : (schedules.length >= 24 ? 'The best 24 timetables' : schedules.length + (schedules.length === 1 ? ' timetable' : ' timetables'));

  const bits = [];
  if (stats.totalCombinations > 0) {
    bits.push(stats.totalCombinations.toLocaleString('en-IN') + ' combinations');
    bits.push(stats.leaves.toLocaleString('en-IN') + ' survived the clashes');
    bits.push(stats.ms + ' ms');
  } else {
    bits.push('opened from a shared link');
  }
  if (stats.truncated) bits.push('search capped for speed');
  $('#results-sub').textContent = bits.join(' · ');

  if (schedules.length === 0) {
    empty.hidden = false;
    empty.querySelector('h2').textContent = 'No conflict-free week exists';
    $('#results-empty-note').textContent =
      unplaceable.length > 0
        ? 'These courses have no sections that fit together: ' +
          [...new Set(unplaceable.map((u) => u.code))].join(', ') +
          '. Try another section, mark a course optional, or drop one.'
        : 'Every combination clashes. Try another section, mark a course optional, or drop one.';
    return;
  }

  empty.hidden = true;

  // One shared time window so every card's week is drawn on the same scale.
  const unionPicks = schedules.flatMap((schedule) => schedule.picks);
  const sharedWindow = timeWindow(unionPicks);

  schedules.forEach((schedule, index) => {
    const card = el('button', {
      type: 'button',
      class: 'result-card' + (index === 0 ? ' is-best' : ''),
      onclick: () => {
        state.chosen = schedule;
        setView('plan');
      },
    });

    const head = el('div', { class: 'result-head' }, [
      el('span', { class: 'result-rank', text: index === 0 ? 'BEST FIT' : '#' + (index + 1) }),
      el('span', { class: 'result-score', text: String(schedule.score) }),
    ]);

    const metrics = el('div', { class: 'result-metrics' }, [
      el('span', {
        class: 'metric' + (schedule.metrics.daysUsed <= 4 ? ' metric-good' : ''),
        text: schedule.metrics.daysUsed + ' days',
      }),
      el('span', {
        class: 'metric' + (schedule.metrics.gapMinutes === 0 ? ' metric-good' : ''),
        text: schedule.metrics.gapMinutes === 0 ? 'no gaps' : formatDuration(schedule.metrics.gapMinutes) + ' gaps',
      }),
      el('span', {
        class: 'metric',
        text: schedule.metrics.credits + ' credits',
      }),
      schedule.metrics.freeDays.length
        ? el('span', {
            class: 'metric metric-good',
            text:
              schedule.metrics.freeDays
                .filter((d) => d < 6)
                .map((d) => DAY_NAMES[d])
                .join(', ') + ' free',
          })
        : null,
    ]);

    const grid = el('div', { class: 'grid grid-mini' });
    card.append(head, metrics, grid, el('span', { class: 'result-open', text: 'Open this week' }));
    list.append(card);
    renderGrid(grid, schedule.picks, {
      mini: true,
      window: sharedWindow,
      freeDays: schedule.metrics.freeDays,
    });
  });
}

/* ---------- plan ---------- */

function renderPlan() {
  const schedule = state.chosen;
  if (!schedule) {
    setView('results');
    return;
  }
  const metrics = schedule.metrics;

  $('#plan-title').textContent = metrics.daysUsed + ' days on campus';
  $('#plan-sub').textContent = [
    formatDuration(metrics.classMinutes) + ' of classes',
    metrics.gapMinutes ? formatDuration(metrics.gapMinutes) + ' of gaps' : 'no gaps',
    'earliest ' + formatClock(metrics.days.filter((d) => d.count).reduce((min, d) => Math.min(min, d.first), 24 * 60)),
    'latest ' + formatClock(metrics.days.filter((d) => d.count).reduce((max, d) => Math.max(max, d.last), 0)),
    metrics.credits + ' credits',
  ].join(' · ');

  renderGrid($('#plan-grid'), schedule.picks, { freeDays: metrics.freeDays });

  const included = new Set(schedule.picks.map((p) => p.course.id));
  const leftOut = state.courses.filter((c) => !included.has(c.id) && c.sections.length > 0);
  const leftOutNote = $('#plan-sub');
  if (leftOut.length) {
    leftOutNote.textContent += ' · left out: ' + leftOut.map((c) => c.code).join(', ');
  }

  const score = $('#plan-score');
  score.textContent = '';
  score.append(
    el('div', { class: 'score-total' }, [
      el('span', { text: 'Total' }),
      el('strong', { text: String(schedule.score) }),
    ])
  );
  const b = schedule.breakdown;
  const lines = [
    ['Base', b.base || 0, +1],
    ['Preferred sections', b.preference, +1],
    ['Optional courses kept', b.optional, +1],
    ['Gap time', b.gap, -1],
    ['Days on campus', b.days, -1],
    ['Early starts', b.early, -1],
    ['Late finishes', b.late, -1],
    ['Long dead blocks', b.longGaps, -1],
    ['Days you wanted free', b.freeDays, -1],
  ];
  for (const [label, value, sign] of lines) {
    if (!value) continue;
    score.append(
      el('div', { class: 'score-line' }, [
        el('span', { text: label }),
        el('strong', { text: (sign > 0 ? '+' : '-') + Math.abs(value) }),
      ])
    );
  }
  score.append(
    el('p', {
      class: 'fine',
      text: 'Ranked with the ' + (PRESETS[state.prefs.preset] || PRESETS.balanced).label.toLowerCase() + ' preset.',
    })
  );

  const days = $('#plan-days');
  days.textContent = '';
  metrics.days.forEach((day, index) => {
    if (index > 5) return;
    const line = el('div', { class: 'day-line' + (day.count ? '' : ' is-free') }, [
      el('span', { class: 'd', text: DAY_NAMES[index] }),
      el('span', {
        class: 't',
        text: day.count
          ? formatClock(day.first) + ' - ' + formatClock(day.last) + ' · ' + day.count + ' classes'
          : 'free',
      }),
      day.gaps.length
        ? el('span', { class: 'g', text: formatDuration(day.gaps.reduce((a, b2) => a + b2, 0)) + ' gap' })
        : null,
    ]);
    days.append(line);
  });

  renderSwaps(schedule);
}

function renderSwaps(schedule) {
  const box = $('#plan-swaps');
  box.textContent = '';
  const usable = state.courses.filter((c) => c.sections.length > 0);
  const { suggestions } = suggestSwaps(usable, schedule.picks, state.prefs, { limit: 4 });

  if (suggestions.length === 0) {
    box.append(el('p', { class: 'fine', text: 'No single-section swap improves this week.' }));
    return;
  }

  for (const suggestion of suggestions) {
    box.append(
      el('button', {
        type: 'button',
        class: 'swap',
        onclick: () => {
          const picks = schedule.picks.map((pick) =>
            pick.course.id === suggestion.course.id ? { course: pick.course, section: suggestion.to } : pick
          );
          state.chosen = evaluate(picks, state.prefs);
          renderPlan();
          toast('Swapped to section ' + suggestion.to.label);
        },
      }, [
        el('strong', { text: suggestion.course.code }),
        ' section ' + suggestion.from.label + ' → ' + suggestion.to.label + ' ',
        el('span', { class: 'metric metric-good', text: '+' + suggestion.gain }),
      ])
    );
  }
}

/* ---------- course dialog ---------- */

let editingCourse = null;
let draftSections = [];

function openCourseDialog(course) {
  editingCourse = course || null;
  draftSections = course
    ? course.sections.map((s) => ({
        label: s.label,
        preference: s.preference,
        meetings: s.meetings.map((m) => ({ ...m })),
      }))
    : [{ label: 'A', preference: 0, meetings: [{ day: 0, start: 9 * 60, end: 9 * 60 + 55, room: '' }] }];

  $('#course-dialog-title').textContent = course ? 'Edit course' : 'Add a course';
  $('#course-code').value = course ? course.code : '';
  $('#course-title').value = course ? course.title : '';
  $('#course-credits').value = course ? course.credits : 3;
  $('#course-optional').checked = Boolean(course && course.optional);
  renderSectionEditor();
  $('#course-dialog').showModal();
  $('#course-code').focus();
}

function renderSectionEditor() {
  const rows = $('#section-rows');
  rows.textContent = '';

  draftSections.forEach((section, sectionIndex) => {
    const block = el('div', { class: 'section-edit' });
    const head = el('div', { class: 'section-edit-head' }, [
      el('input', {
        type: 'text',
        value: section.label,
        'aria-label': 'Section label',
        oninput: (event) => {
          draftSections[sectionIndex].label = event.target.value;
        },
      }),
      el('span', { class: 'fine', text: 'Label, then one row per weekly meeting' }),
      el('button', {
        type: 'button',
        class: 'icon-btn',
        style: 'margin-left:auto',
        text: 'Remove',
        onclick: () => {
          draftSections.splice(sectionIndex, 1);
          renderSectionEditor();
        },
      }),
    ]);
    block.append(head);

    section.meetings.forEach((meeting, meetingIndex) => {
      const row = el('div', { class: 'meeting-edit' });

      const daySelect = el(
        'select',
        {
          'aria-label': 'Day',
          onchange: (event) => {
            draftSections[sectionIndex].meetings[meetingIndex].day = Number(event.target.value);
          },
        },
        DAY_FULL.map((name, index) =>
          el('option', { value: String(index), selected: index === meeting.day, text: name.slice(0, 3) })
        )
      );

      const startInput = el('input', {
        type: 'time',
        step: '300',
        value: formatTime(meeting.start),
        'aria-label': 'Start',
        onchange: (event) => {
          const parsed = parseTime(event.target.value);
          if (parsed != null) draftSections[sectionIndex].meetings[meetingIndex].start = parsed;
        },
      });

      const endInput = el('input', {
        type: 'time',
        step: '300',
        value: formatTime(meeting.end),
        'aria-label': 'End',
        onchange: (event) => {
          const parsed = parseTime(event.target.value);
          if (parsed != null) draftSections[sectionIndex].meetings[meetingIndex].end = parsed;
        },
      });

      const roomInput = el('input', {
        type: 'text',
        value: meeting.room || '',
        placeholder: 'Room',
        'aria-label': 'Room',
        oninput: (event) => {
          draftSections[sectionIndex].meetings[meetingIndex].room = event.target.value;
        },
      });

      const remove = el('button', {
        type: 'button',
        class: 'icon-btn',
        text: '×',
        'aria-label': 'Remove meeting',
        onclick: () => {
          draftSections[sectionIndex].meetings.splice(meetingIndex, 1);
          renderSectionEditor();
        },
      });

      row.append(daySelect, startInput, endInput, roomInput, remove);
      block.append(row);
    });

    block.append(
      el('button', {
        type: 'button',
        class: 'btn btn-small',
        text: 'Add meeting',
        onclick: () => {
          draftSections[sectionIndex].meetings.push({ day: 0, start: 9 * 60, end: 9 * 60 + 55, room: '' });
          renderSectionEditor();
        },
      })
    );

    rows.append(block);
  });
}

function saveCourse(event) {
  event.preventDefault();
  const code = $('#course-code').value.trim();
  const title = $('#course-title').value.trim();
  const credits = Number($('#course-credits').value) || 0;
  const optional = $('#course-optional').checked;

  if (!code || !title) {
    toast('A course needs a code and a title.');
    return;
  }

  const sections = draftSections
    .filter((s) => s.meetings.length > 0)
    .map((s) =>
      makeSection(
        s.label,
        s.meetings
          .filter((m) => m.end > m.start)
          .map((m) => makeMeeting(m.day, m.start, m.end, m.room || '')),
        s.preference || 0
      )
    )
    .filter((s) => s.meetings.length > 0);

  if (editingCourse) {
    editingCourse.code = code;
    editingCourse.title = title;
    editingCourse.credits = credits;
    editingCourse.optional = optional;
    editingCourse.sections = sections;
    if (editingCourse.lockedSectionId && !sections.some((s) => s.id === editingCourse.lockedSectionId)) {
      editingCourse.lockedSectionId = null;
    }
  } else {
    state.courses.push(makeCourse(code, title, credits, sections, optional));
  }

  state.result = null;
  save();
  $('#course-dialog').close();
  renderBuilder();
}

/* ---------- import ---------- */

function openImport() {
  $('#import-text').value = state.courses.length ? serializeCourses(state.courses) : '';
  $('#import-errors').hidden = true;
  $('#import-dialog').showModal();
}

function doImport(event) {
  event.preventDefault();
  const text = $('#import-text').value;
  const { courses, errors } = parseCourses(text);

  const box = $('#import-errors');
  if (errors.length) {
    box.textContent = '';
    box.append(el('strong', { text: errors.length + ' line(s) could not be read' }));
    box.append(el('ul', {}, errors.slice(0, 6).map((message) => el('li', { text: message }))));
    box.hidden = false;
  } else {
    box.hidden = true;
  }

  if (courses.length === 0) {
    if (errors.length === 0) toast('Nothing to import.');
    return;
  }

  const mode = (document.querySelector('input[name="import-mode"]:checked') || {}).value || 'replace';
  state.courses = mode === 'append' ? [...state.courses, ...courses] : courses;
  state.result = null;
  save();
  $('#import-dialog').close();
  renderBuilder();
  toast('Loaded ' + courses.length + ' course' + (courses.length === 1 ? '' : 's'));
}

/* ---------- export and share ---------- */

function downloadIcs() {
  const schedule = state.chosen;
  if (!schedule) return;
  const picks = schedule.picks.map((pick) => ({ courseId: pick.course.id, sectionId: pick.section.id }));
  const ics = buildIcs(
    state.courses,
    picks,
    { weeks: state.prefs.weeks || 16, semesterStart: state.prefs.semesterStart || undefined }
  );
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: 'coursegrid-semester.ics' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Calendar file downloaded');
}

async function copyShareLink() {
  const schedule = state.chosen;
  const picks = schedule
    ? schedule.picks.map((pick) => ({ courseId: pick.course.id, sectionId: pick.section.id }))
    : [];
  const encoded = encodeState({ courses: state.courses, prefs: state.prefs, picks });
  const url = location.origin + location.pathname + '#s=' + encoded;
  history.replaceState(null, '', '#s=' + encoded);
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch (err) {
    window.prompt('Copy this link', url);
  }
}

function restoreFromHash() {
  const match = /#s=(.+)$/.exec(location.hash || '');
  if (!match) return false;
  const decoded = decodeState(match[1]);
  if (!decoded) return false;
  state.courses = decoded.courses;
  state.prefs = { ...defaultPrefs(), ...decoded.prefs };
  if (decoded.picks.length) {
    const picks = [];
    for (const pick of decoded.picks) {
      const course = state.courses.find((c) => c.id === pick.courseId);
      if (!course) continue;
      const section = course.sections.find((s) => s.id === pick.sectionId);
      if (!section) continue;
      picks.push({ course, section });
    }
    if (picks.length) {
      state.chosen = evaluate(picks, state.prefs);
      state.result = { schedules: [state.chosen], stats: { totalCombinations: 0, leaves: 1, ms: 0, truncated: false }, unplaceable: [] };
    }
  }
  save();
  return true;
}

/* ---------- wiring ---------- */

function bind() {
  for (const button of $$('[data-nav]')) {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      setView(button.dataset.nav);
    });
  }

  $('#btn-sample').addEventListener('click', () => {
    const { courses } = parseCourses(SAMPLE_TEXT);
    state.courses = courses;
    state.prefs = { ...defaultPrefs(), ...SAMPLE_PREFS };
    state.result = null;
    save();
    setView('builder');
    toast('Sample semester loaded');
  });

  $('#btn-add-course').addEventListener('click', () => openCourseDialog(null));
  $('#btn-import').addEventListener('click', openImport);
  $('#btn-import-cancel').addEventListener('click', () => $('#import-dialog').close());
  $('#import-form').addEventListener('submit', doImport);
  $('#course-form').addEventListener('submit', saveCourse);
  $('#btn-course-cancel').addEventListener('click', () => $('#course-dialog').close());
  $('#btn-add-section').addEventListener('click', () => {
    draftSections.push({
      label: String.fromCharCode(65 + draftSections.length),
      preference: 0,
      meetings: [{ day: 0, start: 9 * 60, end: 9 * 60 + 55, room: '' }],
    });
    renderSectionEditor();
  });

  $('#btn-solve').addEventListener('click', runSolve);
  $('#btn-ics').addEventListener('click', downloadIcs);
  $('#btn-share').addEventListener('click', copyShareLink);
  $('#btn-print').addEventListener('click', () => window.print());

  for (const radio of $$('input[name="preset"]')) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.prefs.preset = radio.value;
      state.result = null;
      save();
      renderSummary();
    });
  }

  $('#pref-earliest').addEventListener('change', (event) => {
    const parsed = parseTime(event.target.value);
    if (parsed != null) state.prefs.earliest = parsed;
    state.result = null;
    save();
  });

  $('#pref-latest').addEventListener('change', (event) => {
    const parsed = parseTime(event.target.value);
    if (parsed != null) state.prefs.latest = parsed;
    state.result = null;
    save();
  });

  $('#pref-mincredits').addEventListener('change', (event) => {
    state.prefs.minCredits = Math.max(0, Number(event.target.value) || 0);
    state.result = null;
    save();
    renderSummary();
  });

  $('#pref-weeks').addEventListener('change', (event) => {
    state.prefs.weeks = Math.min(40, Math.max(1, Number(event.target.value) || 16));
    save();
  });

  $('#pref-semester').addEventListener('change', (event) => {
    state.prefs.semesterStart = event.target.value;
    save();
  });
}

/* ---------- boot ---------- */

function boot() {
  bind();
  const restored = restoreFromHash();
  if (!restored) load();
  renderHero();
  if (restored && state.chosen) setView('plan');
  else setView('hero');
}

boot();
