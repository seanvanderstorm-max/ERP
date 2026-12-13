import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXA Records outside contributor search \u00b7 Unsubmitted material receipts", async () => {
  await checkWeeklyWorksheet("receipt-draft-open", "draft", null, true, true, true, true, true);
});
