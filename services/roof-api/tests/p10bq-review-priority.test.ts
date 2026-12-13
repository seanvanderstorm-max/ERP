import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BQ explainable review priority Time to assemble a job closeout", async () => {
  await checkWeeklyWorksheet("closeout-draft-to-in-review", "draft", "in_review");
});
