import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHC Saved worksheet comparison \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeeklyWorksheet("contract-accepted-open", "accepted", null, true);
});
