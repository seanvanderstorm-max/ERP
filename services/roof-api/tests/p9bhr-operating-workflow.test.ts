import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHR Saved worksheet comparison \u00b7 Time to submit a material receipt", async () => {
  await checkWeeklyWorksheet("receipt-draft-to-in-review", "draft", "in_review", true);
});
