import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZJ Period record review \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkPeriodRecords("issue-sent-open", "sent", null);
});
