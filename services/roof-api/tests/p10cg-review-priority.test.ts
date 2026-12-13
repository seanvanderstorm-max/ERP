import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CG explainable review priority Cost changes returned for clarification", async () => {
  await checkWeeklyWorksheet("change-in-review-to-draft", "in_review", "draft");
});
