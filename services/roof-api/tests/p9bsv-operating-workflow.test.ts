import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSV Matching contributor subtotal \u00b7 Purchase orders returned for correction", async () => {
  await checkWeeklyWorksheet("order-in-review-to-draft", "in_review", "draft", true, true, true, true);
});
