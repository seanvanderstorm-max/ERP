import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFM Reconciliation worksheet \u00b7 Time to approve a cost change", async () => {
  await checkWeeklyWorksheet("change-in-review-to-accepted", "in_review", "accepted");
});
