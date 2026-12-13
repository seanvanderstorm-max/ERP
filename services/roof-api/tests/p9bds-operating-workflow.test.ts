import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDS Reconciliation worksheet \u00b7 Time to record successful supplier dispatch", async () => {
  await checkWeeklyWorksheet("issue-processing-to-sent", "processing", "sent");
});
