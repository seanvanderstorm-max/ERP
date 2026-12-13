import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOG Weekly record search \u00b7 Unrecovered takeoff failures", async () => {
  await checkWeeklyRecordSearch("takeoff-failed-open", "failed", null);
});
