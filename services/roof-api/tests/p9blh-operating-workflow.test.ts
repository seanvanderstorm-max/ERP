import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLH Worksheet difference tracing \u00b7 Time to queue an authorized supplier order", async () => {
  await checkWeeklyWorksheet("issue-authorized-to-queued", "authorized", "queued", true, true);
});
