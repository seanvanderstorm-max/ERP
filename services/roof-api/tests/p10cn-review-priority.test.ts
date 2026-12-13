import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CN explainable review priority Time to submit an invoice match", async () => {
  await checkWeeklyWorksheet("match-draft-to-in-review", "draft", "in_review");
});
