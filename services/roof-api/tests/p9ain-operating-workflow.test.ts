import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIN Weekly outcomes \u00b7 Cost allocations returned for recoding", async () => {
  await checkWeekOutcomes("allocation-in-review-to-draft", "in_review", "draft");
});
