import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJP Saved worksheet comparison \u00b7 Time to submit an invoice match", async () => {
  await checkWeeklyWorksheet("match-draft-to-in-review", "draft", "in_review", true);
});
