import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10E explainable review priority Estimates waiting for pricing approval", async () => {
  await checkWeeklyWorksheet("estimate-in-review-open", "in_review", null);
});
