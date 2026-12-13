import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHB Saved worksheet comparison \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeeklyWorksheet("contract-recorded-open", "recorded", null, true);
});
