import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BM explainable review priority Time to submit punch item evidence", async () => {
  await checkWeeklyWorksheet("punch-draft-to-in-review", "draft", "in_review");
});
