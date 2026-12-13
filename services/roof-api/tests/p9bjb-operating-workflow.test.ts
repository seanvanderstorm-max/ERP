import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJB Saved worksheet comparison \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeeklyWorksheet("source-draft-open", "draft", null, true);
});
