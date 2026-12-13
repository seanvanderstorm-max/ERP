import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10J explainable review priority Prepared proposals reopened for revision", async () => {
  await checkWeeklyWorksheet("proposal-prepared-to-draft", "prepared", "draft");
});
