import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDJ Reconciliation worksheet \u00b7 Time to verify extracted quantities", async () => {
  await checkWeeklyWorksheet("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
