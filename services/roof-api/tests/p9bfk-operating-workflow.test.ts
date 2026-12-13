import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFK Reconciliation worksheet \u00b7 Cost allocations awaiting approval", async () => {
  await checkWeeklyWorksheet("allocation-in-review-open", "in_review", null);
});
