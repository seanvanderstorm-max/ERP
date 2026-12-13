import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOB Weekly record search \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkWeeklyRecordSearch("contract-accepted-open", "accepted", null);
});
