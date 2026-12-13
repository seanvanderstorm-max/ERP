import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BNI Worksheet difference tracing \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkWeeklyWorksheet("variance-in-review-open", "in_review", null, true, true);
});
