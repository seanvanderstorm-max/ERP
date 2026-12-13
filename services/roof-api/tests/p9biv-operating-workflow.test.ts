import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIV Saved worksheet comparison \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeeklyWorksheet("closeout-draft-open", "draft", null, true);
});
