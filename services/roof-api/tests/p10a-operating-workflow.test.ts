import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10A Reconciled inputs for review suggestions \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeeklyWorksheet("package-in-review-open", "in_review", null, true, true, true, true, true);
});
