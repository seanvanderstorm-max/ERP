import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOK Weekly record search \u00b7 Purchase orders waiting for review", async () => {
  await checkWeeklyRecordSearch("order-in-review-open", "in_review", null);
});
