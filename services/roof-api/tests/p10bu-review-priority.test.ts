import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BU explainable review priority Closeouts awaiting independent review", async () => {
  await checkWeeklyWorksheet("closeout-in-review-open", "in_review", null);
});
