import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BTB Matching contributor subtotal \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkWeeklyWorksheet("issue-sent-open", "sent", null, true, true, true, true);
});
