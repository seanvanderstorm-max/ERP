import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJJ Saved worksheet comparison \u00b7 Cost changes awaiting review", async () => {
  await checkWeeklyWorksheet("change-in-review-open", "in_review", null, true);
});
