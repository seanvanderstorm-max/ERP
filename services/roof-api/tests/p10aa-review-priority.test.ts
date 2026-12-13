import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AA explainable review priority Accepted contracts awaiting job creation", async () => {
  await checkWeeklyWorksheet("contract-accepted-open", "accepted", null);
});
