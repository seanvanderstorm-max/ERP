import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AS explainable review priority Unsubmitted material receipts", async () => {
  await checkWeeklyWorksheet("receipt-draft-open", "draft", null);
});
