import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YZ Period record review \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkPeriodRecords("takeoff-review-ready-open", "review_ready", null);
});
