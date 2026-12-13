import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASO Record week comparison \u00b7 Unsubmitted material receipts", async () => {
  await checkRecordWeeks("receipt-draft-open", "draft", null);
});
