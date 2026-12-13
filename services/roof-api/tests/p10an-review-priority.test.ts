import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AN explainable review priority Orders with uncertain supplier dispatch", async () => {
  await checkWeeklyWorksheet("issue-uncertain-open", "uncertain", null);
});
