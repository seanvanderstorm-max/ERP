import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BEC Reconciliation worksheet \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkWeeklyWorksheet("case-in-review-to-accepted", "in_review", "accepted");
});
