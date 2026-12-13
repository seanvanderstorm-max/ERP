import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXG Records outside contributor search \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkWeeklyWorksheet("case-in-review-open", "in_review", null, true, true, true, true, true);
});
