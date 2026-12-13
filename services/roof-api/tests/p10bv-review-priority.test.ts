import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BV explainable review priority Time to submit a job-cost source", async () => {
  await checkWeeklyWorksheet("source-draft-to-in-review", "draft", "in_review");
});
