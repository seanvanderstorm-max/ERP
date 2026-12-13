import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CT explainable review priority Accounting handoffs returned for correction", async () => {
  await checkWeeklyWorksheet("package-in-review-to-draft", "in_review", "draft");
});
