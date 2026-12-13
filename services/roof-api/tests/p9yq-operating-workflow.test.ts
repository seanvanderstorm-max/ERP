import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YQ Period record review \u00b7 Sent proposals awaiting a first response", async () => {
  await checkPeriodRecords("delivery-sent-open", "sent", null);
});
