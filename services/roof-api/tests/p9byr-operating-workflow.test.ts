import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYR Records outside contributor search \u00b7 Time to clear a variance explanation", async () => {
  await checkWeeklyWorksheet("variance-in-review-to-accepted", "in_review", "accepted", true, true, true, true, true);
});
