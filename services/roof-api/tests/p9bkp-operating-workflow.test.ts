import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKP Worksheet difference tracing \u00b7 Time to first recorded proposal view", async () => {
  await checkWeeklyWorksheet("delivery-sent-to-viewed", "sent", "viewed", true, true);
});
