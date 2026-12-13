import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXP Records outside contributor search \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkWeeklyWorksheet("field-in-review-open", "in_review", null, true, true, true, true, true);
});
