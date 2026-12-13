import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AZ explainable review priority Time to submit a crew plan", async () => {
  await checkWeeklyWorksheet("plan-draft-to-in-review", "draft", "in_review");
});
