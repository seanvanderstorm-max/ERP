import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSN Matching contributor subtotal \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeeklyWorksheet("contract-accepted-open", "accepted", null, true, true, true, true);
});
