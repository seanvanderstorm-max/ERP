import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARV Record week comparison \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkRecordWeeks("contract-recorded-open", "recorded", null);
});
