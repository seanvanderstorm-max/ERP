import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZF Period record review \u00b7 Time to queue an authorized supplier order", async () => {
  await checkPeriodRecords("issue-authorized-to-queued", "authorized", "queued");
});
