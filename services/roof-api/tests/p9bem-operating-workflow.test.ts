import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BEM Reconciliation worksheet \u00b7 Daily reports returned to the field", async () => {
  await checkWeeklyWorksheet("field-in-review-to-draft", "in_review", "draft");
});
