import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YX Period record review \u00b7 Time to verify extracted quantities", async () => {
  await checkPeriodRecords("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
