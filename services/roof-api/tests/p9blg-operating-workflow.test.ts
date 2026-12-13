import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLG Worksheet difference tracing \u00b7 Purchase orders waiting for review", async () => {
  await checkWeeklyWorksheet("order-in-review-open", "in_review", null, true, true);
});
