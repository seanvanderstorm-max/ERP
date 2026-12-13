import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGJ Saved worksheet comparison \u00b7 Time to clear a proposal for delivery", async () => {
  await checkWeeklyWorksheet("proposal-in-review-to-prepared", "in_review", "prepared", true);
});
