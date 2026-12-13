import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AL explainable review priority Time to record successful supplier dispatch", async () => {
  await checkWeeklyWorksheet("issue-processing-to-sent", "processing", "sent");
});
