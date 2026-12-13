import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKH Worksheet difference tracing \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeeklyWorksheet("proposal-in-review-open", "in_review", null, true, true);
});
