import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BQD Worksheet contributor search \u00b7 Installed progress awaiting verification", async () => {
  await checkWeeklyWorksheet("progress-in-review-open", "in_review", null, true, true, true);
});
