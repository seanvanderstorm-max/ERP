import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APQ Weekly record search \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkWeeklyRecordSearch("punch-in-review-open", "in_review", null);
});
