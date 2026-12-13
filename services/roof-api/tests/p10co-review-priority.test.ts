import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CO explainable review priority Time to approve a supplier invoice match", async () => {
  await checkWeeklyWorksheet("match-in-review-to-accepted", "in_review", "accepted");
});
