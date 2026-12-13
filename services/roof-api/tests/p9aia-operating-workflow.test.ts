import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIA Weekly outcomes \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkWeekOutcomes("punch-in-review-open", "in_review", null);
});
