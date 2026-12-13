import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANZ Weekly record search \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkWeeklyRecordSearch("contract-accepted-to-converted", "accepted", "converted");
});
