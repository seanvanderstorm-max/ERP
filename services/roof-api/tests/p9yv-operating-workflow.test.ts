import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YV Period record review \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkPeriodRecords("contract-accepted-open", "accepted", null);
});
