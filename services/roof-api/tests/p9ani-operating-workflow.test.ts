import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANI Weekly record search \u00b7 Time to clear a proposal for delivery", async () => {
  await checkWeeklyRecordSearch("proposal-in-review-to-prepared", "in_review", "prepared");
});
