import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BTG Matching contributor subtotal \u00b7 Material receipts awaiting acceptance", async () => {
  await checkWeeklyWorksheet("receipt-in-review-open", "in_review", null, true, true, true, true);
});
