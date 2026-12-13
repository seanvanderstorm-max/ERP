import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUH Matching contributor subtotal \u00b7 Closeouts awaiting independent review", async () => {
  await checkWeeklyWorksheet("closeout-in-review-open", "in_review", null, true, true, true, true);
});
