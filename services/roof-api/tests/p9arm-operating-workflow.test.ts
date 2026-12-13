import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARM Record week comparison \u00b7 Time to authorize a prepared delivery", async () => {
  await checkRecordWeeks("delivery-prepared-to-authorized", "prepared", "authorized");
});
