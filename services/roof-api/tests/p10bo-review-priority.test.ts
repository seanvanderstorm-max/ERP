import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BO explainable review priority Punch evidence returned for correction", async () => {
  await checkWeeklyWorksheet("punch-in-review-to-draft", "in_review", "draft");
});
