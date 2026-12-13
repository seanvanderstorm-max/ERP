import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CH explainable review priority Cost changes awaiting review", async () => {
  await checkWeeklyWorksheet("change-in-review-open", "in_review", null);
});
