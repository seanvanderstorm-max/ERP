import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYC Records outside contributor search \u00b7 Closeouts awaiting independent review", async () => {
  await checkWeeklyWorksheet("closeout-in-review-open", "in_review", null, true, true, true, true, true);
});
