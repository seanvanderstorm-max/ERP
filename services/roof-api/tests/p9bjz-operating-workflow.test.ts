import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJZ Worksheet difference tracing \u00b7 Time to approve a submitted estimate", async () => {
  await checkWeeklyWorksheet("estimate-in-review-to-approved", "in_review", "approved", true, true);
});
