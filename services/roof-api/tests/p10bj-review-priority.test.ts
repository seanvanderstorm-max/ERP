import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BJ explainable review priority Time to verify installed progress", async () => {
  await checkWeeklyWorksheet("progress-in-review-to-accepted", "in_review", "accepted");
});
