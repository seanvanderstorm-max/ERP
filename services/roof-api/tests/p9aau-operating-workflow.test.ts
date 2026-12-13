import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAU Period record review \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkPeriodRecords("source-draft-open", "draft", null);
});
