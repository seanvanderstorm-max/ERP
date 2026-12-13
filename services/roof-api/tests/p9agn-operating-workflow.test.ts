import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGN Weekly outcomes \u00b7 Time to verify extracted quantities", async () => {
  await checkWeekOutcomes("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
