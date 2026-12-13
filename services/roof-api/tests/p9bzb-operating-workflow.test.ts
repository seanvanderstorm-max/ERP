import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BZB Records outside contributor search \u00b7 Accounting handoffs returned for correction", async () => {
  await checkWeeklyWorksheet("package-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
