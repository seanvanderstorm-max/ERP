import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BIN Saved worksheet comparison \u00b7 Installed progress awaiting verification", async () => {
  await checkWeeklyWorksheet("progress-in-review-open", "in_review", null, true);
});
