import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BK explainable review priority Progress reviews returned for measurement corrections", async () => {
  await checkWeeklyWorksheet("progress-in-review-to-draft", "in_review", "draft");
});
