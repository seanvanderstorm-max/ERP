import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOA Weekly record search \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkWeeklyRecordSearch("contract-recorded-open", "recorded", null);
});
