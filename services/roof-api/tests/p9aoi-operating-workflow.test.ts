import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOI Weekly record search \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkWeeklyRecordSearch("order-in-review-to-prepared", "in_review", "prepared");
});
