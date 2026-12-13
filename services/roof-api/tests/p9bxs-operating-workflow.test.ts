import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXS Records outside contributor search \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkWeeklyWorksheet("progress-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
