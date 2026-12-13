import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLU Worksheet difference tracing \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeeklyWorksheet("case-accepted-open", "accepted", null, true, true);
});
