import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIO Weekly outcomes \u00b7 Cost allocations awaiting approval", async () => {
  await checkWeekOutcomes("allocation-in-review-open", "in_review", null);
});
