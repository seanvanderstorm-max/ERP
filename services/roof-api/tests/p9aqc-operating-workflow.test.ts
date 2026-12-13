import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQC Weekly record search \u00b7 Time to approve cost coding", async () => {
  await checkWeeklyRecordSearch("allocation-in-review-to-accepted", "in_review", "accepted");
});
