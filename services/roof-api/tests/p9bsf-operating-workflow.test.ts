import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSF Matching contributor subtotal \u00b7 Time to first recorded proposal view", async () => {
  await checkWeeklyWorksheet("delivery-sent-to-viewed", "sent", "viewed", true, true, true, true);
});
