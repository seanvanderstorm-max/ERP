import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AO explainable review priority Issued orders awaiting acknowledgement", async () => {
  await checkWeeklyWorksheet("issue-sent-open", "sent", null);
});
