import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHN Saved worksheet comparison \u00b7 Time to record successful supplier dispatch", async () => {
  await checkWeeklyWorksheet("issue-processing-to-sent", "processing", "sent", true);
});
