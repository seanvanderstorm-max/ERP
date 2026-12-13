import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKB Worksheet difference tracing \u00b7 Estimates waiting for pricing approval", async () => {
  await checkWeeklyWorksheet("estimate-in-review-open", "in_review", null, true, true);
});
