import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYG Records outside contributor search \u00b7 Job-cost sources waiting for verification", async () => {
  await checkWeeklyWorksheet("source-in-review-open", "in_review", null, true, true, true, true, true);
});
