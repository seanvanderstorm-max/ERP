import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BC explainable review priority Crew plans awaiting scheduling approval", async () => {
  await checkWeeklyWorksheet("plan-in-review-open", "in_review", null);
});
