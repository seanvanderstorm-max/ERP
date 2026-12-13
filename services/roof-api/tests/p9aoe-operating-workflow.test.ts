import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOE Weekly record search \u00b7 Takeoff processing failures after intake", async () => {
  await checkWeeklyRecordSearch("takeoff-intake-to-failed", "intake", "failed");
});
