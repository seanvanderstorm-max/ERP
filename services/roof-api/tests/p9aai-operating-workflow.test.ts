import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAI Period record review \u00b7 Time to accept punch item evidence", async () => {
  await checkPeriodRecords("punch-in-review-to-accepted", "in_review", "accepted");
});
