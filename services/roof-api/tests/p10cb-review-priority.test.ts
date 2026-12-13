import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CB explainable review priority Time to approve cost coding", async () => {
  await checkWeeklyWorksheet("allocation-in-review-to-accepted", "in_review", "accepted");
});
