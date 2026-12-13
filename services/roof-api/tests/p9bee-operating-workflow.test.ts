import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BEE Reconciliation worksheet \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeeklyWorksheet("case-accepted-open", "accepted", null);
});
