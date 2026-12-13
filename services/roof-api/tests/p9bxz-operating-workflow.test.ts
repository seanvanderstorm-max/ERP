import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXZ Records outside contributor search \u00b7 Time to accept a job closeout packet", async () => {
  await checkWeeklyWorksheet("closeout-in-review-to-accepted", "in_review", "accepted", true, true, true, true, true);
});
