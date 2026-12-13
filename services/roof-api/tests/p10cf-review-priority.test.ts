import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CF explainable review priority Time to approve a cost change", async () => {
  await checkWeeklyWorksheet("change-in-review-to-accepted", "in_review", "accepted");
});
