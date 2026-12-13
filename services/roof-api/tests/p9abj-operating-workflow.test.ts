import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABJ Period record review \u00b7 Time to approve a supplier invoice match", async () => {
  await checkPeriodRecords("match-in-review-to-accepted", "in_review", "accepted");
});
