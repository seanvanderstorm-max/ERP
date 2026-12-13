import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIK Saved worksheet comparison \u00b7 Time to submit an installed progress review", async () => {
  await checkWeeklyWorksheet("progress-draft-to-in-review", "draft", "in_review", true);
});
