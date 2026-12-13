import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXE Records outside contributor search \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkWeeklyWorksheet("case-accepted-to-resolved", "accepted", "resolved", true, true, true, true, true);
});
