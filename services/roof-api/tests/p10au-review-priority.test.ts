import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AU explainable review priority Time to submit a supplier discrepancy", async () => {
  await checkWeeklyWorksheet("case-draft-to-in-review", "draft", "in_review");
});
