import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHB Weekly outcomes \u00b7 Time to verify received materials", async () => {
  await checkWeekOutcomes("receipt-in-review-to-accepted", "in_review", "accepted");
});
