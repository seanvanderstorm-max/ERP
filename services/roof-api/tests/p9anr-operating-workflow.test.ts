import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANR Weekly record search \u00b7 Time to authorize a prepared delivery", async () => {
  await checkWeeklyRecordSearch("delivery-prepared-to-authorized", "prepared", "authorized");
});
