import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BCN Reconciliation worksheet \u00b7 Time to prepare a proposal for review", async () => {
  await checkWeeklyWorksheet("proposal-draft-to-in-review", "draft", "in_review");
});
