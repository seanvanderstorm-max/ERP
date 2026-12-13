import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFP Reconciliation worksheet \u00b7 Time to submit a variance explanation", async () => {
  await checkWeeklyWorksheet("variance-draft-to-in-review", "draft", "in_review");
});
