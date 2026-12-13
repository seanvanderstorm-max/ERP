import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUU Matching contributor subtotal \u00b7 Cost changes awaiting review", async () => {
  await checkWeeklyWorksheet("change-in-review-open", "in_review", null, true, true, true, true);
});
