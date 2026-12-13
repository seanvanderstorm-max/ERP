import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AK explainable review priority Time to queue an authorized supplier order", async () => {
  await checkWeeklyWorksheet("issue-authorized-to-queued", "authorized", "queued");
});
