import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10Q explainable review priority Time to authorize a prepared delivery", async () => {
  await checkWeeklyWorksheet("delivery-prepared-to-authorized", "prepared", "authorized");
});
