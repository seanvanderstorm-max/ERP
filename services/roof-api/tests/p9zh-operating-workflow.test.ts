import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZH Period record review \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkPeriodRecords("issue-processing-to-acknowledged", "processing", "acknowledged");
});
