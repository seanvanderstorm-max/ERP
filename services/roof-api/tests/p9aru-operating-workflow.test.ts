import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARU Record week comparison \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkRecordWeeks("contract-accepted-to-converted", "accepted", "converted");
});
