import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AJ explainable review priority Purchase orders waiting for review", async () => {
  await checkWeeklyWorksheet("order-in-review-open", "in_review", null);
});
