import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGS Weekly outcomes \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkWeekOutcomes("order-in-review-to-prepared", "in_review", "prepared");
});
