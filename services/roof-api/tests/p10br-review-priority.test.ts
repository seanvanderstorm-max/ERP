import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BR explainable review priority Time to accept a job closeout packet", async () => {
  await checkWeeklyWorksheet("closeout-in-review-to-accepted", "in_review", "accepted");
});
