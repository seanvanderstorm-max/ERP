import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZS Period record review \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkPeriodRecords("case-accepted-open", "accepted", null);
});
