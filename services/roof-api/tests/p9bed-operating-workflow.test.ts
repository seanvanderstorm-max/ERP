import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BED Reconciliation worksheet \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkWeeklyWorksheet("case-accepted-to-resolved", "accepted", "resolved");
});
