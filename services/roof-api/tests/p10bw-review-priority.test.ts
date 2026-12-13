import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BW explainable review priority Time to verify a job-cost source", async () => {
  await checkWeeklyWorksheet("source-in-review-to-accepted", "in_review", "accepted");
});
