import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BRX Matching contributor subtotal \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeeklyWorksheet("proposal-in-review-open", "in_review", null, true, true, true, true);
});
