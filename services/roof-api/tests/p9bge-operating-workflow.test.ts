import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGE Saved worksheet comparison \u00b7 Time to approve a submitted estimate", async () => {
  await checkWeeklyWorksheet("estimate-in-review-to-approved", "in_review", "approved", true);
});
