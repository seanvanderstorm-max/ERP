import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUQ Matching contributor subtotal \u00b7 Cost allocations awaiting approval", async () => {
  await checkWeeklyWorksheet("allocation-in-review-open", "in_review", null, true, true, true, true);
});
