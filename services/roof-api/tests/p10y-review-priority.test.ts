import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10Y explainable review priority Time to convert an accepted contract to a job", async () => {
  await checkWeeklyWorksheet("contract-accepted-to-converted", "accepted", "converted");
});
