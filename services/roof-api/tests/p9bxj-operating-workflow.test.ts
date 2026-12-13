import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXJ Records outside contributor search \u00b7 Crew plans returned for revision", async () => {
  await checkWeeklyWorksheet("plan-in-review-to-draft", "in_review", "draft", true, true, true, true, true);
});
