import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BY explainable review priority Job-cost sources waiting for verification", async () => {
  await checkWeeklyWorksheet("source-in-review-open", "in_review", null);
});
