import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHO Saved worksheet comparison \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkWeeklyWorksheet("issue-processing-to-acknowledged", "processing", "acknowledged", true);
});
