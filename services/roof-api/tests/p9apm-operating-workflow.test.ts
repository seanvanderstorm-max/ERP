import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APM Weekly record search \u00b7 Installed progress awaiting verification", async () => {
  await checkWeeklyRecordSearch("progress-in-review-open", "in_review", null);
});
