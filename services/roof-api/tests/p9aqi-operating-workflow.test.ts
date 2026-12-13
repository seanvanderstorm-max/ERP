import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQI Weekly record search \u00b7 Cost changes awaiting review", async () => {
  await checkWeeklyRecordSearch("change-in-review-open", "in_review", null);
});
