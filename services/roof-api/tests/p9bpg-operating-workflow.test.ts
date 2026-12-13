import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BPG Worksheet contributor search \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkWeeklyWorksheet("issue-sent-open", "sent", null, true, true, true);
});
