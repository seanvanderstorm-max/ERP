import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKW Worksheet difference tracing \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeeklyWorksheet("contract-recorded-open", "recorded", null, true, true);
});
