import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BWS Records outside contributor search \u00b7 Time to queue an authorized supplier order", async () => {
  await checkWeeklyWorksheet("issue-authorized-to-queued", "authorized", "queued", true, true, true, true, true);
});
