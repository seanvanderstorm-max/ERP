import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANL Weekly record search \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeeklyRecordSearch("proposal-in-review-open", "in_review", null);
});
