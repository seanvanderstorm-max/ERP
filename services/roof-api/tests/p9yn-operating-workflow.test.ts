import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YN Period record review \u00b7 Time to first recorded proposal view", async () => {
  await checkPeriodRecords("delivery-sent-to-viewed", "sent", "viewed");
});
