import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXB Records outside contributor search \u00b7 Material receipts awaiting acceptance", async () => {
  await checkWeeklyWorksheet("receipt-in-review-open", "in_review", null, true, true, true, true, true);
});
