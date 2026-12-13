import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGM Weekly outcomes \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkWeekOutcomes("takeoff-intake-to-review-ready", "intake", "review_ready");
});
