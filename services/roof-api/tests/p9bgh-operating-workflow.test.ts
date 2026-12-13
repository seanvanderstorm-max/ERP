import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGH Saved worksheet comparison \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkWeeklyWorksheet("estimate-draft-open", "draft", null, true);
});
