import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BI explainable review priority Time to submit an installed progress review", async () => {
  await checkWeeklyWorksheet("progress-draft-to-in-review", "draft", "in_review");
});
