import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AP explainable review priority Time to submit a material receipt", async () => {
  await checkWeeklyWorksheet("receipt-draft-to-in-review", "draft", "in_review");
});
