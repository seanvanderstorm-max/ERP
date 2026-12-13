import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUX Matching contributor subtotal \u00b7 Variance explanations returned to the preparer", async () => {
  await checkWeeklyWorksheet("variance-in-review-to-draft", "in_review", "draft", true, true, true, true);
});
