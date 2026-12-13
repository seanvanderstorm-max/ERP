import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AY explainable review priority Discrepancy remedies awaiting approval", async () => {
  await checkWeeklyWorksheet("case-in-review-open", "in_review", null);
});
