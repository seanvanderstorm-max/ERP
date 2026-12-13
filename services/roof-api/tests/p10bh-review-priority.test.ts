import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BH explainable review priority Daily field reports awaiting supervisor review", async () => {
  await checkWeeklyWorksheet("field-in-review-open", "in_review", null);
});
