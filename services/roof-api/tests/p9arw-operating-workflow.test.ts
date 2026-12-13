import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARW Record week comparison \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkRecordWeeks("contract-accepted-open", "accepted", null);
});
