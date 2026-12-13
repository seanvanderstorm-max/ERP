import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFC Reconciliation worksheet \u00b7 Time to submit a job-cost source", async () => {
  await checkWeeklyWorksheet("source-draft-to-in-review", "draft", "in_review");
});
