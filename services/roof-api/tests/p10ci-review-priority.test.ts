import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CI explainable review priority Time to submit a variance explanation", async () => {
  await checkWeeklyWorksheet("variance-draft-to-in-review", "draft", "in_review");
});
