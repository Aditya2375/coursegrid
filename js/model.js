// Coursegrid - data model, parsing, formatting, calendar export and share links.
// Plain ES module, no dependencies. Everything here is pure so it can be tested in Node.

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_ICS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
export const SLOT_MINUTES = 5;
export const SLOTS_PER_DAY = (24 * 60) / SLOT_MINUTES;

let nextId = 1;
export function uid(prefix = 'id') {
  return prefix + nextId++;
}

export function resetIds() {
  nextId = 1;
}

/* ---------- time helpers ---------- */

export function parseTime(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function formatTime(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

export function formatClock(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? h + suffix : h + ':' + String(mm).padStart(2, '0') + suffix;
}

export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return m + 'm';
  if (m === 0) return h + 'h';
  return h + 'h ' + m + 'm';
}

export function parseDay(text) {
  const t = String(text).trim().toLowerCase();
  if (!t) return null;
  const short = DAY_NAMES.map((d) => d.toLowerCase());
  const full = DAY_FULL.map((d) => d.toLowerCase());
  let i = short.indexOf(t.slice(0, 3));
  if (i === -1) i = full.findIndex((d) => d.startsWith(t));
  return i === -1 ? null : i;
}

/* ---------- model construction ---------- */

export function makeMeeting(day, start, end, room = '') {
  return { day, start, end, room };
}

export function makeSection(label, meetings = [], preference = 0) {
  return { id: uid('sec'), label: label || 'A', meetings, preference };
}

export function makeCourse(code, title, credits, sections = [], optional = false) {
  return { id: uid('crs'), code: code || 'NEW', title: title || 'Untitled course', credits, sections, optional };
}

export function normalizeCourse(course) {
  return {
    id: course.id || uid('crs'),
    code: String(course.code || 'COURSE').trim(),
    title: String(course.title || 'Untitled course').trim(),
    credits: Number.isFinite(Number(course.credits)) ? Number(course.credits) : 0,
    optional: Boolean(course.optional),
    sections: (course.sections || []).map((s) => ({
      id: s.id || uid('sec'),
      label: String(s.label || 'A').trim(),
      preference: Number(s.preference) || 0,
      meetings: (s.meetings || []).map((m) => ({
        day: Number(m.day),
        start: Number(m.start),
        end: Number(m.end),
        room: m.room ? String(m.room) : '',
      })),
    })),
  };
}

/* ---------- paste parser ----------
   One course per block:

     CS F211 | Data Structures and Algorithms | 3
     A: Mon 08:00-08:55 L-201; Wed 10:00-10:55 L-201
     B: Mon 10:00-10:55 L-201; Wed 08:00-08:55 L-201

   The header line accepts "|", tab or comma separators. Section lines start with
   the section label and a colon. Meetings are separated by ";" or "|".
   Times accept 08:00-08:55 or 8:00am-8:55am.
*/

function parseClockToken(token) {
  const t = token.trim().toLowerCase();
  const ampm = /(am|pm)$/.exec(t);
  if (ampm) {
    let body = t.replace(/(am|pm)$/, '');
    if (!body.includes(':')) body += ':00';
    const parsed = parseTime(body);
    if (parsed == null) return null;
    let h = Math.floor(parsed / 60);
    const m = parsed % 60;
    if (ampm[1] === 'pm' && h < 12) h += 12;
    if (ampm[1] === 'am' && h === 12) h = 0;
    return h * 60 + m;
  }
  return parseTime(t.includes(':') ? t : t + ':00');
}

export function parseCourses(text) {
  const courses = [];
  const errors = [];
  const lines = String(text).split(/\r?\n/);
  let current = null;
  let lineNo = 0;

  for (const raw of lines) {
    lineNo += 1;
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    const headerMatch = /^(.+?)\s*[|\t,]\s*(.+?)\s*[|\t,]\s*([\d.]+)\s*(\?)?\s*$/.exec(line);
    const sectionMatch = /^([A-Za-z0-9]{1,6})\s*:\s*(.+)$/.exec(line);

    if (headerMatch && !sectionMatch) {
      current = makeCourse(
        headerMatch[1].trim(),
        headerMatch[2].trim(),
        Number(headerMatch[3]),
        [],
        Boolean(headerMatch[4])
      );
      courses.push(current);
      continue;
    }

    if (sectionMatch && current) {
      const label = sectionMatch[1].trim();
      const meetings = [];
      const errorsBefore = errors.length;
      const parts = sectionMatch[2].split(/[;|]/).map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        const tokens = part.split(/\s+/).filter(Boolean);
        const day = parseDay(tokens[0]);
        if (day == null) {
          errors.push('Line ' + lineNo + ': could not read the day in "' + part + '"');
          continue;
        }
        const range = tokens.find((t) => t.includes('-') && t.includes(':'));
        if (!range) {
          errors.push('Line ' + lineNo + ': could not read a time range in "' + part + '"');
          continue;
        }
        const dash = range.indexOf('-');
        const start = parseClockToken(range.slice(0, dash));
        const end = parseClockToken(range.slice(dash + 1));
        if (start == null || end == null || end <= start) {
          errors.push('Line ' + lineNo + ': "' + range + '" is not a usable time range');
          continue;
        }
        const roomIndex = tokens.indexOf(range);
        const room = tokens.slice(roomIndex + 1).join(' ');
        meetings.push(makeMeeting(day, start, end, room));
      }
      if (meetings.length === 0) {
        if (errors.length === errorsBefore) {
          errors.push('Line ' + lineNo + ': section ' + label + ' has no usable meetings');
        }
        continue;
      }
      current.sections.push(makeSection(label, meetings));
      continue;
    }

    if (sectionMatch && !current) {
      errors.push('Line ' + lineNo + ': section "' + sectionMatch[1] + '" appears before any course header');
      continue;
    }

    errors.push('Line ' + lineNo + ': could not read "' + line + '"');
  }

  return { courses, errors };
}

export function serializeCourses(courses) {
  return courses
    .map((c) => {
      const head = c.code + ' | ' + c.title + ' | ' + c.credits + (c.optional ? ' ?' : '');
      const body = c.sections
        .map((s) => {
          const meetings = s.meetings
            .map((m) => DAY_NAMES[m.day] + ' ' + formatTime(m.start) + '-' + formatTime(m.end) + (m.room ? ' ' + m.room : ''))
            .join('; ');
          return '  ' + s.label + ': ' + meetings;
        })
        .join('\n');
      return head + '\n' + body;
    })
    .join('\n\n');
}

/* ---------- totals used by the UI ---------- */

export function courseContactMinutes(section) {
  return section.meetings.reduce((sum, m) => sum + Math.max(0, m.end - m.start), 0);
}

export function totalCredits(courses) {
  return courses.reduce((sum, c) => sum + (Number(c.credits) || 0), 0);
}

/* ---------- iCalendar export ---------- */

function icsEscape(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function charBytes(char) {
  const code = char.codePointAt(0);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

function icsFold(line) {
  // RFC 5545 line folding at 75 octets, never splitting a UTF-8 sequence.
  let total = 0;
  for (const char of line) total += charBytes(char);
  if (total <= 75) return line;
  const out = [];
  let current = '';
  let currentBytes = 0;
  for (const char of line) {
    const size = charBytes(char);
    if (currentBytes + size > 73) {
      out.push(current);
      current = char;
      currentBytes = size;
    } else {
      current += char;
      currentBytes += size;
    }
  }
  if (current) out.push(current);
  return out.join('\r\n ');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function icsStamp(date, minutes) {
  const d = new Date(date.getTime());
  d.setMinutes(d.getMinutes() + minutes);
  return (
    d.getFullYear() +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    'T' +
    pad2(d.getHours()) +
    pad2(d.getMinutes()) +
    '00'
  );
}

function addDays(date, days) {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function nextWeekday(from, dayIndex) {
  // our dayIndex 0 = Monday; JS getDay() 0 = Sunday
  const target = (dayIndex + 1) % 7;
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const delta = (target - d.getDay() + 7) % 7;
  return addDays(d, delta);
}

export function buildIcs(courses, picks, options = {}) {
  const weeks = Math.min(40, Math.max(1, Number(options.weeks) || 16));
  const startISO = options.semesterStart || new Date().toISOString().slice(0, 10);
  const start = new Date(startISO + 'T00:00:00');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Coursegrid//Semester timetable//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Coursegrid semester',
  ];

  const byCourse = new Map(courses.map((c) => [c.id, c]));
  for (const pick of picks) {
    const course = byCourse.get(pick.courseId);
    if (!course) continue;
    const section = course.sections.find((s) => s.id === pick.sectionId);
    if (!section) continue;
    for (const meeting of section.meetings) {
      const first = nextWeekday(start, meeting.day);
      const summary = course.code + ' ' + course.title + ' (Sec ' + section.label + ')';
      lines.push('BEGIN:VEVENT');
      lines.push(
        icsFold(
          'UID:' +
            course.code.replace(/[^A-Za-z0-9]/g, '') +
            '-' +
            section.label +
            '-' +
            meeting.day +
            '-' +
            meeting.start +
            '@coursegrid'
        )
      );
      lines.push('DTSTAMP:' + stamp);
      lines.push(icsFold('DTSTART:' + icsStamp(first, meeting.start)));
      lines.push(icsFold('DTEND:' + icsStamp(first, meeting.end)));
      lines.push(icsFold('RRULE:FREQ=WEEKLY;BYDAY=' + DAY_ICS[meeting.day] + ';COUNT=' + weeks));
      lines.push(icsFold('SUMMARY:' + icsEscape(summary)));
      if (meeting.room) lines.push(icsFold('LOCATION:' + icsEscape(meeting.room)));
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/* ---------- share links ---------- */

function toBase64Url(text) {
  if (typeof btoa === 'function') {
    return btoa(unescape(encodeURIComponent(text)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
  return Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  if (typeof atob === 'function') {
    return decodeURIComponent(escape(atob(padded)));
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function encodeState(state) {
  return toBase64Url(JSON.stringify({ v: 1, ...state }));
}

export function decodeState(text) {
  try {
    const parsed = JSON.parse(fromBase64Url(text));
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.courses)) return null;
    return {
      courses: parsed.courses.map(normalizeCourse),
      prefs: parsed.prefs || {},
      picks: Array.isArray(parsed.picks) ? parsed.picks : [],
    };
  } catch (err) {
    return null;
  }
}

/* ---------- scoring presets and defaults ---------- */

export const PRESETS = {
  balanced: {
    label: 'Balanced',
    hint: 'A fair mix: not too many days, not too much dead time.',
    weights: { gap: 1, day: 260, early: 1.2, late: 1.0, longGap: 40 },
  },
  fewdays: {
    label: 'Fewest days on campus',
    hint: 'Push everything into as few days as possible; gaps are fine.',
    weights: { gap: 0.35, day: 900, early: 0.5, late: 0.5, longGap: 10 },
  },
  compact: {
    label: 'Least dead time',
    hint: 'Back-to-back blocks, even if that means more days on campus.',
    weights: { gap: 1.6, day: 140, early: 0.9, late: 0.9, longGap: 120 },
  },
  humane: {
    label: 'Human hours',
    hint: 'No early mornings, no late evenings; gaps are tolerated.',
    weights: { gap: 0.7, day: 220, early: 3.2, late: 2.6, longGap: 20 },
  },
};

export function defaultPrefs() {
  return {
    preset: 'balanced',
    earliest: parseTime('09:00'),
    latest: parseTime('17:00'),
    freeDays: [],
    minCredits: 0,
    maxCredits: 0,
    semesterStart: '',
    weeks: 16,
  };
}
