import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSO Matching contributor subtotal \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkWeeklyWorksheet("takeoff-intake-to-review-ready", "intake", "review_ready", true, true, true, true);
});
