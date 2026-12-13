import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXN Records outside contributor search \u00b7 Daily reports returned to the field", async () => {
  await checkWeeklyWorksheet("field-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
