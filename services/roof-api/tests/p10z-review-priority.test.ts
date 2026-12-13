import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10Z explainable review priority Contracts awaiting independent acceptance", async () => {
  await checkWeeklyWorksheet("contract-recorded-open", "recorded", null);
});
