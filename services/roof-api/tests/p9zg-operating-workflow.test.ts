import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZG Period record review \u00b7 Time to record successful supplier dispatch", async () => {
  await checkPeriodRecords("issue-processing-to-sent", "processing", "sent");
});
