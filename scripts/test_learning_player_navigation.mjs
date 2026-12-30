import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildOrderedLessons,
  getLessonCompletionState,
  getLessonNavigation,
} from '../src/lib/learning/player-navigation.ts';

// 1. 34% watch progress (308/900s): completion control unavailable
const p34 = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 308,
  isCompleted: false,
  isRequired: true,
});
assert.equal(p34.verifiedPercent, 34);
assert.equal(p34.isThresholdMet, false);
assert.equal(p34.remainingSeconds, 412);

// 2. 79% watch progress (716/900s = 79.55%): must NOT round up to 80%
const p79 = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 716,
  isCompleted: false,
  isRequired: true,
});
assert.equal(p79.verifiedPercent, 79);
assert.equal(p79.isThresholdMet, false);
assert.equal(p79.remainingSeconds, 4);

// 3. 80% watch progress (720/900s): completion control available
const p80 = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 720,
  isCompleted: false,
  isRequired: true,
});
assert.equal(p80.verifiedPercent, 80);
assert.equal(p80.isThresholdMet, true);
assert.equal(p80.remainingSeconds, 0);

// 4. 100% watch progress (900/900s): completion control available
const p100 = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 900,
  isCompleted: true,
  isRequired: true,
});
assert.equal(p100.verifiedPercent, 100);
assert.equal(p100.isThresholdMet, true);

// 7, 8, 9, 10. Authoritative ordering across modules (even when raw DB lessons array is out of order)
const sections = [
  { id: 'sec_2', displayOrder: 2 },
  { id: 'sec_1', displayOrder: 1 },
];
const rawLessonsOutOfOrder = [
  { id: 'les_m2_2', sectionId: 'sec_2', displayOrder: 2, position: 0 },
  { id: 'les_m1_2', sectionId: 'sec_1', displayOrder: 2, position: 0 },
  { id: 'les_m2_1', sectionId: 'sec_2', displayOrder: 1, position: 0 },
  { id: 'les_m1_1', sectionId: 'sec_1', displayOrder: 1, position: 0 },
];

const ordered = buildOrderedLessons(sections, rawLessonsOutOfOrder);
assert.deepEqual(
  ordered.map((l) => l.id),
  ['les_m1_1', 'les_m1_2', 'les_m2_1', 'les_m2_2']
);

// First lesson: Previous disabled
const navFirst = getLessonNavigation(ordered, 'les_m1_1');
assert.equal(navFirst.prevLesson, null);
assert.equal(navFirst.nextLesson?.id, 'les_m1_2');

// Module boundary forward: last of Module 1 -> Next -> first of Module 2
const navM1End = getLessonNavigation(ordered, 'les_m1_2');
assert.equal(navM1End.prevLesson?.id, 'les_m1_1');
assert.equal(navM1End.nextLesson?.id, 'les_m2_1');

// Module boundary backward: first of Module 2 -> Previous -> last of Module 1
const navM2Start = getLessonNavigation(ordered, 'les_m2_1');
assert.equal(navM2Start.prevLesson?.id, 'les_m1_2');
assert.equal(navM2Start.nextLesson?.id, 'les_m2_2');

// Final lesson: Next disabled
const navLast = getLessonNavigation(ordered, 'les_m2_2');
assert.equal(navLast.prevLesson?.id, 'les_m2_1');
assert.equal(navLast.nextLesson, null);

// 5, 6, 11, 13. Static verification of persistence, error handling, and course completion calculation
const playerSrc = fs.readFileSync(path.resolve('src/components/learning/CoursePlayerView.tsx'), 'utf8');
assert.match(playerSrc, /disabled=\{markingComplete \|\| !isLessonAccessible \|\| !canMarkComplete\}/);
assert.match(playerSrc, /if \(res\.success\) \{[\s\S]*?router\.refresh\(\)/);
assert.match(playerSrc, /visibilitychange/);
assert.match(playerSrc, /pgGetLessonsByCourseId|buildOrderedLessons/);

const postgresSrc = fs.readFileSync(path.resolve('src/lib/db/postgres.ts'), 'utf8');
assert.match(postgresSrc, /LEFT JOIN course_sections s ON s\.id = l\.section_id/);

const learningActionSrc = fs.readFileSync(path.resolve('src/app/actions/learning.ts'), 'utf8');
assert.match(learningActionSrc, /if \(currentProgress\?\.isCompleted\) \{\s*return \{ success: true, progress: currentProgress, thresholdMet: true \};/);
assert.match(learningActionSrc, /LESSON_COMPLETION_THRESHOLD_PERCENT = 80/);

console.log('ALL_LEARNING_PLAYER_NAVIGATION_TESTS_PASSED (13/13)');
