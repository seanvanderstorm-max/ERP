import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APO Weekly record search \u00b7 Time to accept punch item evidence", async () => {
  await checkWeeklyRecordSearch("punch-in-review-to-accepted", "in_review", "accepted");
});
