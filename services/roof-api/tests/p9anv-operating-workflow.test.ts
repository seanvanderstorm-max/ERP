import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANV Weekly record search \u00b7 Viewed proposals declined", async () => {
  await checkWeeklyRecordSearch("delivery-viewed-to-declined", "viewed", "declined");
});
