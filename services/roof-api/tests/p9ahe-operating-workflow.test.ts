import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHE Weekly outcomes \u00b7 Material receipts awaiting acceptance", async () => {
  await checkWeekOutcomes("receipt-in-review-open", "in_review", null);
});
