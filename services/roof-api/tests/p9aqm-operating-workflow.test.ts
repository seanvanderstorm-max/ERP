import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQM Weekly record search \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkWeeklyRecordSearch("variance-in-review-open", "in_review", null);
});
