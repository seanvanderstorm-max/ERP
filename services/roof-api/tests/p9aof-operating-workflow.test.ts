import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOF Weekly record search \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkWeeklyRecordSearch("takeoff-review-ready-open", "review_ready", null);
});
