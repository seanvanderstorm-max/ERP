import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BRV Matching contributor subtotal \u00b7 Proposals returned for rewriting", async () => {
  await checkWeeklyWorksheet("proposal-in-review-to-draft", "in_review", "draft", true, true, true, true);
});
