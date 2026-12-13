import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AX explainable review priority Approved supplier remedies awaiting resolution", async () => {
  await checkWeeklyWorksheet("case-accepted-open", "accepted", null);
});
