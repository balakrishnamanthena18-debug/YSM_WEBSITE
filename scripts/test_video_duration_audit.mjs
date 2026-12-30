import assert from 'node:assert/strict';
import {
  getDurationMismatchStatus,
  getLessonCompletionState,
} from '../src/lib/learning/player-navigation.ts';

// 1. Actual video shorter than configured duration (308s vs 900s) -> flags mismatch & blocks 80%
const shorter = getDurationMismatchStatus(900, 308);
assert.equal(shorter.status, 'shorter');
assert.equal(shorter.reportedDuration, 308);
assert.equal(shorter.blocks80PercentThreshold, true);

// 2. Actual video equal to configured duration (900s vs 900s)
const equal = getDurationMismatchStatus(900, 900);
assert.equal(equal.status, 'equal');
assert.equal(equal.blocks80PercentThreshold, false);

// 3. Actual video longer than configured duration (8769s vs 900s)
const longer = getDurationMismatchStatus(900, 8769);
assert.equal(longer.status, 'longer');
assert.equal(longer.blocks80PercentThreshold, false);

// 4. YouTube duration unavailable -> falls back safely to configured duration
const unavail = getDurationMismatchStatus(900, undefined);
assert.equal(unavail.status, 'unavailable');
assert.equal(unavail.reportedDuration, null);
assert.equal(unavail.blocks80PercentThreshold, false);

// 5. Video ended before 80% verified watch (308/900s = 34%) -> NOT complete
const endedEarly = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 308,
  isCompleted: false,
  isRequired: true,
});
assert.equal(endedEarly.isThresholdMet, false);
assert.equal(endedEarly.verifiedPercent, 34);

// 6. Exactly 80% verified watch (720/900s) -> threshold met
const exact80 = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 720,
  isCompleted: false,
  isRequired: true,
});
assert.equal(exact80.isThresholdMet, true);
assert.equal(exact80.verifiedPercent, 80);

// 7. Reload & resume behavior: saved 427s restores 427s verified watch (47% < 80%)
const resumed = getLessonCompletionState({
  durationSeconds: 900,
  verifiedWatchSeconds: 427,
  isCompleted: false,
  isRequired: true,
});
assert.equal(resumed.verifiedSeconds, 427);
assert.equal(resumed.verifiedPercent, 47);
assert.equal(resumed.isThresholdMet, false);

console.log('ALL_VIDEO_DURATION_AUDIT_TESTS_PASSED (7/7)');
