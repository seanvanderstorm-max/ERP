import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BF explainable review priority Daily reports returned to the field", async () => {
  await checkWeeklyWorksheet("field-in-review-to-draft", "in_review", "draft");
});
