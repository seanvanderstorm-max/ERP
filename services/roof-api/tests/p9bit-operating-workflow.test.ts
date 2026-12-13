import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIT Saved worksheet comparison \u00b7 Time to accept a job closeout packet", async () => {
  await checkWeeklyWorksheet("closeout-in-review-to-accepted", "in_review", "accepted", true);
});
