import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIJ Weekly outcomes \u00b7 Job-cost sources waiting for verification", async () => {
  await checkWeekOutcomes("source-in-review-open", "in_review", null);
});
