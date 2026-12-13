import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CA explainable review priority Time to submit a job-cost allocation", async () => {
  await checkWeeklyWorksheet("allocation-draft-to-in-review", "draft", "in_review");
});
