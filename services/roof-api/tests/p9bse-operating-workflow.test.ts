import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSE Matching contributor subtotal \u00b7 Time from authorization to sending", async () => {
  await checkWeeklyWorksheet("delivery-authorized-to-sent", "authorized", "sent", true, true, true, true);
});
