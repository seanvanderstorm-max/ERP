import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10V explainable review priority Sent proposals awaiting a first response", async () => {
  await checkWeeklyWorksheet("delivery-sent-open", "sent", null);
});
