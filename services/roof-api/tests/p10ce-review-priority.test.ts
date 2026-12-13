import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CE explainable review priority Time to submit a cost change", async () => {
  await checkWeeklyWorksheet("change-draft-to-in-review", "draft", "in_review");
});
