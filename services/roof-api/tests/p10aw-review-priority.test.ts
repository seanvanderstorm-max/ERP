import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AW explainable review priority Time to complete an approved supplier remedy", async () => {
  await checkWeeklyWorksheet("case-accepted-to-resolved", "accepted", "resolved");
});
