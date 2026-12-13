import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLF Worksheet difference tracing \u00b7 Purchase orders returned for correction", async () => {
  await checkWeeklyWorksheet("order-in-review-to-draft", "in_review", "draft", true, true);
});
