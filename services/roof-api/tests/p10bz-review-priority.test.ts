import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BZ explainable review priority Job-cost evidence awaiting submission", async () => {
  await checkWeeklyWorksheet("source-draft-open", "draft", null);
});
