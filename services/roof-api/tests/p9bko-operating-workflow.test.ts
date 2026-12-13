import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKO Worksheet difference tracing \u00b7 Time from authorization to sending", async () => {
  await checkWeeklyWorksheet("delivery-authorized-to-sent", "authorized", "sent", true, true);
});
