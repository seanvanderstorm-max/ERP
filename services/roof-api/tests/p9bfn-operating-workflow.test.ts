import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BFN Reconciliation worksheet \u00b7 Cost changes returned for clarification", async () => {
  await checkWeeklyWorksheet("change-in-review-to-draft", "in_review", "draft");
});
