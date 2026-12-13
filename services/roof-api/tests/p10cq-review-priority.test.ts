import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CQ explainable review priority Invoice matches awaiting review", async () => {
  await checkWeeklyWorksheet("match-in-review-open", "in_review", null);
});
