import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYS Records outside contributor search \u00b7 Variance explanations returned to the preparer", async () => {
  await checkWeeklyWorksheet("variance-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
