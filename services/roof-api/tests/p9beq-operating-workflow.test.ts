import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BEQ Reconciliation worksheet \u00b7 Time to verify installed progress", async () => {
  await checkWeeklyWorksheet("progress-in-review-to-accepted", "in_review", "accepted");
});
