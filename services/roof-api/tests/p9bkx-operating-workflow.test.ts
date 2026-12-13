import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKX Worksheet difference tracing \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeeklyWorksheet("contract-accepted-open", "accepted", null, true, true);
});
