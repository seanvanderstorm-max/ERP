import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANY Weekly record search \u00b7 Time to accept a recorded contract", async () => {
  await checkWeeklyRecordSearch("contract-recorded-to-accepted", "recorded", "accepted");
});
