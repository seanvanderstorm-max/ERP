import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BWZ Records outside contributor search \u00b7 Material receipts returned for correction", async () => {
  await checkWeeklyWorksheet("receipt-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
