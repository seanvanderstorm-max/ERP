import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIS Saved worksheet comparison \u00b7 Time to assemble a job closeout", async () => {
  await checkWeeklyWorksheet("closeout-draft-to-in-review", "draft", "in_review", true);
});
