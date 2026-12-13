import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10D explainable review priority Estimate reviews returned for changes", async () => {
  await checkWeeklyWorksheet("estimate-in-review-to-draft", "in_review", "draft");
});
