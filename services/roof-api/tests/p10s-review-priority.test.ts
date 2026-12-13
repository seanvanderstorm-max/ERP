import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10S explainable review priority Time to first recorded proposal view", async () => {
  await checkWeeklyWorksheet("delivery-sent-to-viewed", "sent", "viewed");
});
