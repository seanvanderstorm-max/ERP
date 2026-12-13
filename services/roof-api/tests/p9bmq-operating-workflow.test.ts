import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BMQ Worksheet difference tracing \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeeklyWorksheet("closeout-draft-open", "draft", null, true, true);
});
