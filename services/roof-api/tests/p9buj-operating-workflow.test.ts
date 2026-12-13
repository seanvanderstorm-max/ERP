import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUJ Matching contributor subtotal \u00b7 Time to verify a job-cost source", async () => {
  await checkWeeklyWorksheet("source-in-review-to-accepted", "in_review", "accepted", true, true, true, true);
});
