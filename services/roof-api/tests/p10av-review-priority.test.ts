import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AV explainable review priority Time to approve a discrepancy remedy", async () => {
  await checkWeeklyWorksheet("case-in-review-to-accepted", "in_review", "accepted");
});
