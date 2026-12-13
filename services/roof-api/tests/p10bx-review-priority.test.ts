import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BX explainable review priority Job-cost sources returned for correction", async () => {
  await checkWeeklyWorksheet("source-in-review-to-draft", "in_review", "draft");
});
