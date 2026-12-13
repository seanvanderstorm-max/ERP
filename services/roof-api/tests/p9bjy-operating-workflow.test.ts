import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJY Worksheet difference tracing \u00b7 Time to submit an estimate", async () => {
  await checkWeeklyWorksheet("estimate-draft-to-in-review", "draft", "in_review", true, true);
});
