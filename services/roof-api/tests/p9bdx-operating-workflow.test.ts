import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDX Reconciliation worksheet \u00b7 Time to verify received materials", async () => {
  await checkWeeklyWorksheet("receipt-in-review-to-accepted", "in_review", "accepted");
});
