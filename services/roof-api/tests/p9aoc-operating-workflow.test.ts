import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOC Weekly record search \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkWeeklyRecordSearch("takeoff-intake-to-review-ready", "intake", "review_ready");
});
