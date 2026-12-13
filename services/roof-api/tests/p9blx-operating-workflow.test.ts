import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLX Worksheet difference tracing \u00b7 Time to approve a crew plan", async () => {
  await checkWeeklyWorksheet("plan-in-review-to-approved", "in_review", "approved", true, true);
});
