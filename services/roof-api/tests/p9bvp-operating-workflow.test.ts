import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVP Records outside contributor search \u00b7 Time to clear a proposal for delivery", async () => {
  await checkWeeklyWorksheet("proposal-in-review-to-prepared", "in_review", "prepared", true, true, true, true, true);
});
