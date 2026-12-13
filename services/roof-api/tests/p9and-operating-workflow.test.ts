import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AND Weekly record search \u00b7 Time to approve a submitted estimate", async () => {
  await checkWeeklyRecordSearch("estimate-in-review-to-approved", "in_review", "approved");
});
