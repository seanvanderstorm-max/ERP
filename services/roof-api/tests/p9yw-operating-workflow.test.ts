import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YW Period record review \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkPeriodRecords("takeoff-intake-to-review-ready", "intake", "review_ready");
});
