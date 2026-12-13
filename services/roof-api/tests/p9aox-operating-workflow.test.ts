import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOX Weekly record search \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkWeeklyRecordSearch("case-accepted-to-resolved", "accepted", "resolved");
});
