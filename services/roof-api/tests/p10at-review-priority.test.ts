import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AT explainable review priority Material receipts awaiting acceptance", async () => {
  await checkWeeklyWorksheet("receipt-in-review-open", "in_review", null);
});
