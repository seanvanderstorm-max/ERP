import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSK Matching contributor subtotal \u00b7 Time to accept a recorded contract", async () => {
  await checkWeeklyWorksheet("contract-recorded-to-accepted", "recorded", "accepted", true, true, true, true);
});
