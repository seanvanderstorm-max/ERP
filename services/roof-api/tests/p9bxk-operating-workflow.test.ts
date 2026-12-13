import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXK Records outside contributor search \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkWeeklyWorksheet("plan-in-review-open", "in_review", null, true, true, true, true, true);
});
