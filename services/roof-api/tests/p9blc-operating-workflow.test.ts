import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLC Worksheet difference tracing \u00b7 Unrecovered takeoff failures", async () => {
  await checkWeeklyWorksheet("takeoff-failed-open", "failed", null, true, true);
});
