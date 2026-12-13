import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHJ Weekly outcomes \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkWeekOutcomes("case-in-review-open", "in_review", null);
});
