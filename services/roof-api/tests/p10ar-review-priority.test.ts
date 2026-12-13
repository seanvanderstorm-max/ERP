import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AR explainable review priority Material receipts returned for correction", async () => {
  await checkWeeklyWorksheet("receipt-in-review-to-draft", "in_review", "draft");
});
