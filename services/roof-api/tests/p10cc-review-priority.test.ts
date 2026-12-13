import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CC explainable review priority Cost allocations returned for recoding", async () => {
  await checkWeeklyWorksheet("allocation-in-review-to-draft", "in_review", "draft");
});
