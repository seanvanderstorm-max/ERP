import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYA Records outside contributor search \u00b7 Closeout packets returned for missing support", async () => {
  await checkWeeklyWorksheet("closeout-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
