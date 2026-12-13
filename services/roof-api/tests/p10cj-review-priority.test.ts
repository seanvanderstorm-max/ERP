import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CJ explainable review priority Time to clear a variance explanation", async () => {
  await checkWeeklyWorksheet("variance-in-review-to-accepted", "in_review", "accepted");
});
