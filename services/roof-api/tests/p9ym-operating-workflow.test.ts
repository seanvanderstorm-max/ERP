import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YM Period record review \u00b7 Time from authorization to sending", async () => {
  await checkPeriodRecords("delivery-authorized-to-sent", "authorized", "sent");
});
