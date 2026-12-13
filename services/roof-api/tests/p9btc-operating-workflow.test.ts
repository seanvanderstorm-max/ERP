import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BTC Matching contributor subtotal \u00b7 Time to submit a material receipt", async () => {
  await checkWeeklyWorksheet("receipt-draft-to-in-review", "draft", "in_review", true, true, true, true);
});
