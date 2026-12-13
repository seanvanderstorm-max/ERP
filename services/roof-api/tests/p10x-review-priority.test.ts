import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10X explainable review priority Time to accept a recorded contract", async () => {
  await checkWeeklyWorksheet("contract-recorded-to-accepted", "recorded", "accepted");
});
