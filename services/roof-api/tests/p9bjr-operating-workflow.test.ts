import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJR Saved worksheet comparison \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkWeeklyWorksheet("match-in-review-to-draft", "in_review", "draft", true);
});
