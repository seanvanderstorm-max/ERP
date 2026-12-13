import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFE Reconciliation worksheet \u00b7 Job-cost sources returned for correction", async () => {
  await checkWeeklyWorksheet("source-in-review-to-draft", "in_review", "draft");
});
