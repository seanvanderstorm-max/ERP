import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIB Saved worksheet comparison \u00b7 Time to submit a crew plan", async () => {
  await checkWeeklyWorksheet("plan-draft-to-in-review", "draft", "in_review", true);
});
