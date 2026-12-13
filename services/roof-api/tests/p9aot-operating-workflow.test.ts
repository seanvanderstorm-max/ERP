import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOT Weekly record search \u00b7 Unsubmitted material receipts", async () => {
  await checkWeeklyRecordSearch("receipt-draft-open", "draft", null);
});
