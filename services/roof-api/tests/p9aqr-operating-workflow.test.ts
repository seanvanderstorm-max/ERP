import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQR Weekly record search \u00b7 Invoice matches awaiting review", async () => {
  await checkWeeklyRecordSearch("match-in-review-open", "in_review", null);
});
