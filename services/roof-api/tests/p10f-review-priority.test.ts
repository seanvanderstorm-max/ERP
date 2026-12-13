import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10F explainable review priority Age of unsubmitted estimate drafts", async () => {
  await checkWeeklyWorksheet("estimate-draft-open", "draft", null);
});
