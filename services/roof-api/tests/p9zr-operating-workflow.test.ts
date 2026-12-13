import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZR Period record review \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkPeriodRecords("case-accepted-to-resolved", "accepted", "resolved");
});
