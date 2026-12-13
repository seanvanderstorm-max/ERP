import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVS Records outside contributor search \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeeklyWorksheet("proposal-in-review-open", "in_review", null, true, true, true, true, true);
});
