import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CP explainable review priority Invoice matches returned for reconciliation", async () => {
  await checkWeeklyWorksheet("match-in-review-to-draft", "in_review", "draft");
});
