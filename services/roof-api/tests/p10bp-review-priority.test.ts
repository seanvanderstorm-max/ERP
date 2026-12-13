import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BP explainable review priority Punch evidence awaiting a reviewer", async () => {
  await checkWeeklyWorksheet("punch-in-review-open", "in_review", null);
});
