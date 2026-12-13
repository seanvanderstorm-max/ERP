import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10B explainable review priority Time to submit an estimate", async () => {
  await checkWeeklyWorksheet("estimate-draft-to-in-review", "draft", "in_review");
});
