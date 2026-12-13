import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVM Records outside contributor search \u00b7 Estimates waiting for pricing approval", async () => {
  await checkWeeklyWorksheet("estimate-in-review-open", "in_review", null, true, true, true, true, true);
});
