import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AE explainable review priority Takeoffs awaiting quantity review", async () => {
  await checkWeeklyWorksheet("takeoff-review-ready-open", "review_ready", null);
});
