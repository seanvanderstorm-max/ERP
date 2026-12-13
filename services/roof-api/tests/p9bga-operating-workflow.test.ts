import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGA Reconciliation worksheet \u00b7 Accounting handoffs returned for correction", async () => {
  await checkWeeklyWorksheet("package-in-review-to-draft", "in_review", "draft");
});
