import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BMM Worksheet difference tracing \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkWeeklyWorksheet("punch-in-review-open", "in_review", null, true, true);
});
