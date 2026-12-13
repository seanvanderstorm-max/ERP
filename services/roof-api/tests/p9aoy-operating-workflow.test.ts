import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOY Weekly record search \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeeklyRecordSearch("case-accepted-open", "accepted", null);
});
