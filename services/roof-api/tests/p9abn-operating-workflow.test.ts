import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABN Period record review \u00b7 Time to accept an accounting handoff", async () => {
  await checkPeriodRecords("package-in-review-to-accepted", "in_review", "accepted");
});
