import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCourses,
  serializeCourses,
  parseTime,
  formatTime,
  formatDuration,
  parseDay,
  buildIcs,
  encodeState,
  decodeState,
  makeCourse,
  makeSection,
  makeMeeting,
  resetIds,
} from '../js/model.js';

test('parses a course block with sections and rooms', () => {
  resetIds();
  const text = `CS F211 | Data Structures | 3
  A: Mon 08:00-08:55 L-201; Wed 10:00-10:55 L-201
  B: Tue 09:00-09:55; Thu 09:00-09:55`;
  const { courses, errors } = parseCourses(text);
  assert.deepEqual(errors, []);
  assert.equal(courses.length, 1);
  assert.equal(courses[0].code, 'CS F211');
  assert.equal(courses[0].credits, 3);
  assert.equal(courses[0].sections.length, 2);
  assert.equal(courses[0].sections[0].meetings[0].start, 480);
  assert.equal(courses[0].sections[0].meetings[0].room, 'L-201');
  assert.equal(courses[0].sections[1].meetings[1].day, 3);
});

test('parses tab separated headers and am/pm times', () => {
  const text = 'MA 101\tCalculus\t4\n  A: Mon 8:00am-8:55am; Wed 2:00pm-3:30pm';
  const { courses, errors } = parseCourses(text);
  assert.deepEqual(errors, []);
  assert.equal(courses[0].title, 'Calculus');
  assert.equal(courses[0].sections[0].meetings[0].start, 480);
  assert.equal(courses[0].sections[0].meetings[1].start, 840);
  assert.equal(courses[0].sections[0].meetings[1].end, 930);
});

test('reports unreadable lines instead of dropping them silently', () => {
  const text = `CS F211 | Data Structures | 3
  A: Funday 08:00-08:55`;
  const { courses, errors } = parseCourses(text);
  assert.equal(courses.length, 1);
  assert.equal(courses[0].sections.length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /could not read the day/);
});

test('rejects a backwards time range', () => {
  const { errors } = parseCourses('CS F1 | X | 3\n  A: Mon 10:00-09:00');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /not a usable time range/);
});

test('serialize then parse round-trips a course', () => {
  resetIds();
  const course = makeCourse('PH F101', 'Physics', 3, [
    makeSection('A', [makeMeeting(0, 540, 595, 'L-1'), makeMeeting(2, 600, 655, 'L-1')]),
    makeSection('B', [makeMeeting(1, 480, 535, '')]),
  ]);
  const text = serializeCourses([course]);
  const parsed = parseCourses(text);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.courses.length, 1);
  assert.equal(parsed.courses[0].sections.length, 2);
  assert.equal(parsed.courses[0].sections[0].meetings.length, 2);
  assert.equal(parsed.courses[0].sections[0].meetings[1].start, 600);
  assert.equal(parsed.courses[0].sections[1].meetings[0].room, '');
});

test('time helpers behave at the edges', () => {
  assert.equal(parseTime('00:00'), 0);
  assert.equal(parseTime('23:59'), 1439);
  assert.equal(parseTime('24:00'), 1440);
  assert.equal(parseTime('24:30'), null);
  assert.equal(parseTime('9:5'), null);
  assert.equal(formatTime(480), '08:00');
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatDuration(0), '0m');
  assert.equal(formatDuration(60), '1h');
  assert.equal(formatDuration(95), '1h 35m');
  assert.equal(parseDay('monday'), 0);
  assert.equal(parseDay('Thu'), 3);
  assert.equal(parseDay('sunday'), 6);
  assert.equal(parseDay('funday'), null);
});

test('ics export writes one event per weekly meeting', () => {
  resetIds();
  const course = makeCourse('CS F211', 'Data Structures, with commas; and semicolons', 3, [
    makeSection('A', [makeMeeting(0, 480, 535, 'L-201'), makeMeeting(2, 600, 655, 'L-201')]),
  ]);
  const picks = [{ courseId: course.id, sectionId: course.sections[0].id }];
  const ics = buildIcs([course], picks, { weeks: 12, semesterStart: '2026-01-05' });
  const events = ics.split('BEGIN:VEVENT').length - 1;
  assert.equal(events, 2);
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=12/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=WE;COUNT=12/);
  assert.match(ics, /SUMMARY:CS F211 Data Structures\\, with commas\\; and semicolons \(Sec A\)/);
  assert.match(ics, /DTSTART:20260105T080000/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line too long: ${line}`);
  }
});

test('share links round-trip unicode course titles', () => {
  resetIds();
  const course = makeCourse('HI F101', 'इतिहास — History & Ideas', 2, [
    makeSection('A', [makeMeeting(4, 540, 595, 'L-9')]),
  ]);
  const encoded = encodeState({ courses: [course], prefs: { preset: 'compact' }, picks: [] });
  assert.ok(!/[+/=]/.test(encoded));
  const decoded = decodeState(encoded);
  assert.ok(decoded);
  assert.equal(decoded.courses[0].title, 'इतिहास — History & Ideas');
  assert.equal(decoded.courses[0].sections[0].meetings[0].day, 4);
  assert.equal(decoded.prefs.preset, 'compact');
});

test('a corrupt share link decodes to null instead of throwing', () => {
  assert.equal(decodeState('not-a-real-payload'), null);
  assert.equal(decodeState(''), null);
});
