// Coursegrid - a sample semester so the tool can be tried without typing anything.
// Illustrative data for an engineering term with parallel sections. A trailing
// question mark on a header line marks a course that may be left out.

export const SAMPLE_TEXT = `CS F211 | Data Structures and Algorithms | 3
  A: Mon 08:00-08:55 L-201; Wed 10:00-10:55 L-201; Fri 09:00-09:55 L-201
  B: Mon 10:00-10:55 L-201; Wed 08:00-08:55 L-201; Fri 11:00-11:55 L-201
  C: Tue 09:00-09:55 L-201; Thu 10:00-10:55 L-201; Fri 08:00-08:55 L-201
  D: Mon 14:00-14:55 L-201; Wed 15:00-15:55 L-201; Fri 14:00-14:55 L-201

CS F212 | Database Systems | 3
  A: Tue 10:00-10:55 L-305; Thu 09:00-09:55 L-305; Fri 10:00-10:55 L-305
  B: Mon 11:00-11:55 L-305; Wed 09:00-09:55 L-305; Fri 12:00-12:55 L-305
  C: Tue 14:00-14:55 L-305; Thu 14:00-14:55 L-305; Fri 15:00-15:55 L-305
  D: Mon 09:00-09:55 L-305; Wed 11:00-11:55 L-305; Fri 16:00-16:55 L-305

CS F213 | Object Oriented Programming | 3
  A: Mon 09:00-09:55 L-112; Tue 11:00-11:55 L-112; Thu 08:00-08:55 L-112
  B: Tue 08:00-08:55 L-112; Wed 12:00-12:55 L-112; Fri 11:00-11:55 L-112
  C: Mon 16:00-16:55 L-112; Wed 14:00-14:55 L-112; Thu 15:00-15:55 L-112
  D: Tue 12:00-12:55 L-112; Thu 11:00-11:55 L-112; Fri 09:00-09:55 L-112

MATH F211 | Discrete Mathematics | 3
  A: Mon 10:00-10:55 L-410; Wed 10:00-10:55 L-410; Fri 10:00-10:55 L-410
  B: Mon 12:00-12:55 L-410; Wed 12:00-12:55 L-410; Fri 12:00-12:55 L-410
  C: Tue 15:00-15:55 L-410; Thu 15:00-15:55 L-410; Fri 15:00-15:55 L-410

EEE F211 | Electrical Machines and Drives | 3
  A: Mon 11:00-11:55 L-021; Tue 09:00-09:55 L-021; Thu 11:00-11:55 L-021
  B: Mon 15:00-15:55 L-021; Wed 11:00-11:55 L-021; Fri 08:00-08:55 L-021
  C: Tue 16:00-16:55 L-021; Thu 16:00-16:55 L-021; Fri 16:00-16:55 L-021

CS F214 | Digital Logic Design | 3
  A: Mon 09:00-09:55 L-207; Wed 09:00-09:55 L-207; Fri 09:00-09:55 L-207
  B: Tue 10:00-10:55 L-207; Thu 10:00-10:55 L-207; Fri 10:00-10:55 L-207
  C: Mon 14:00-14:55 L-207; Wed 14:00-14:55 L-207; Fri 14:00-14:55 L-207

CS F215 | Computer Networks | 3
  A: Tue 11:00-11:55 L-303; Thu 11:00-11:55 L-303; Fri 11:00-11:55 L-303
  B: Mon 12:00-12:55 L-303; Wed 12:00-12:55 L-303; Fri 12:00-12:55 L-303
  C: Tue 14:00-14:55 L-303; Thu 14:00-14:55 L-303; Fri 14:00-14:55 L-303
  D: Mon 16:00-16:55 L-303; Wed 16:00-16:55 L-303; Fri 16:00-16:55 L-303

CS F216 | Operating Systems | 3
  A: Mon 08:00-08:55 L-118; Wed 08:00-08:55 L-118; Fri 08:00-08:55 L-118
  B: Tue 08:00-08:55 L-118; Thu 08:00-08:55 L-118; Fri 09:00-09:55 L-118
  C: Mon 13:00-13:55 L-118; Wed 13:00-13:55 L-118; Fri 13:00-13:55 L-118
  D: Tue 13:00-13:55 L-118; Thu 13:00-13:55 L-118; Fri 15:00-15:55 L-118

CS F217 | Data Structures Lab | 1 ?
  L1: Tue 14:00-16:50 L-118; Thu 14:00-16:50 L-118
  L2: Wed 14:00-16:50 L-118; Fri 14:00-16:50 L-118
  L3: Mon 14:00-16:50 L-118; Wed 16:00-18:50 L-118

HSS F241 | Ethics, Technology and Society | 2 ?
  A: Tue 12:00-12:55 L-502; Thu 12:00-12:55 L-502
  B: Wed 15:00-15:55 L-502; Fri 15:00-15:55 L-502`;

export const SAMPLE_PREFS = {
  preset: 'balanced',
  earliest: 9 * 60,
  latest: 17 * 60,
  freeDays: [5],
  minCredits: 0,
  maxCredits: 0,
  semesterStart: '',
  weeks: 16,
};
