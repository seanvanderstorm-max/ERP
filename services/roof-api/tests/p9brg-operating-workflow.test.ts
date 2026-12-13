import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BRG Worksheet contributor search \u00b7 Time to approve a supplier invoice match", async () => {
  await checkWeeklyWorksheet("match-in-review-to-accepted", "in_review", "accepted", true, true, true);
});
