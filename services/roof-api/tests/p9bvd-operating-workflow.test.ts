import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVD Matching contributor subtotal \u00b7 Invoice matches awaiting review", async () => {
  await checkWeeklyWorksheet("match-in-review-open", "in_review", null, true, true, true, true);
});
