import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKA Worksheet difference tracing \u00b7 Estimate reviews returned for changes", async () => {
  await checkWeeklyWorksheet("estimate-in-review-to-draft", "in_review", "draft", true, true);
});
