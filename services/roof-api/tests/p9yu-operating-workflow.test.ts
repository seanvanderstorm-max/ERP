import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YU Period record review \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkPeriodRecords("contract-recorded-open", "recorded", null);
});
