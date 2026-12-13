import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIQ Saved worksheet comparison \u00b7 Punch evidence returned for correction", async () => {
  await checkWeeklyWorksheet("punch-in-review-to-draft", "in_review", "draft", true);
});
