import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVC Matching contributor subtotal \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkWeeklyWorksheet("match-in-review-to-draft", "in_review", "draft", true, true, true, true);
});
