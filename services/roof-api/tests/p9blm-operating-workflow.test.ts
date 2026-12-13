import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLM Worksheet difference tracing \u00b7 Time to submit a material receipt", async () => {
  await checkWeeklyWorksheet("receipt-draft-to-in-review", "draft", "in_review", true, true);
});
