import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDL Reconciliation worksheet \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkWeeklyWorksheet("takeoff-review-ready-open", "review_ready", null);
});
