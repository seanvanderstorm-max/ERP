import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BQY Worksheet contributor search \u00b7 Cost changes returned for clarification", async () => {
  await checkWeeklyWorksheet("change-in-review-to-draft", "in_review", "draft", true, true, true);
});
