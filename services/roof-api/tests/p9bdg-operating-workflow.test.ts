import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDG Reconciliation worksheet \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeeklyWorksheet("contract-recorded-open", "recorded", null);
});
