import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BCI Reconciliation worksheet \u00b7 Time to submit an estimate", async () => {
  await checkWeeklyWorksheet("estimate-draft-to-in-review", "draft", "in_review");
});
