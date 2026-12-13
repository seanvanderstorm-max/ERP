import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJG Saved worksheet comparison \u00b7 Time to submit a cost change", async () => {
  await checkWeeklyWorksheet("change-draft-to-in-review", "draft", "in_review", true);
});
