import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFP Weekly outcomes \u00b7 Estimates waiting for pricing approval", async () => {
  await checkWeekOutcomes("estimate-in-review-open", "in_review", null);
});
