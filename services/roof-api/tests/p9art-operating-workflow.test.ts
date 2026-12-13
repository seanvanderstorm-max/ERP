import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ART Record week comparison \u00b7 Time to accept a recorded contract", async () => {
  await checkRecordWeeks("contract-recorded-to-accepted", "recorded", "accepted");
});
