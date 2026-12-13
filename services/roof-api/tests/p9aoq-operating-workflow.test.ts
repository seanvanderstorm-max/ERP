import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOQ Weekly record search \u00b7 Time to submit a material receipt", async () => {
  await checkWeeklyRecordSearch("receipt-draft-to-in-review", "draft", "in_review");
});
