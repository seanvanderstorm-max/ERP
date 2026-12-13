import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUF Matching contributor subtotal \u00b7 Closeout packets returned for missing support", async () => {
  await checkWeeklyWorksheet("closeout-in-review-to-draft", "in_review", "draft", true, true, true, true);
});
