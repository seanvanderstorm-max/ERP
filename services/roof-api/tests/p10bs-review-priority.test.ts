import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BS explainable review priority Closeout packets returned for missing support", async () => {
  await checkWeeklyWorksheet("closeout-in-review-to-draft", "in_review", "draft");
});
