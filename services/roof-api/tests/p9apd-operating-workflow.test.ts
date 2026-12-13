import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APD Weekly record search \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkWeeklyRecordSearch("plan-in-review-open", "in_review", null);
});
