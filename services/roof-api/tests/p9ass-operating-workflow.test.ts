import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASS Record week comparison \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkRecordWeeks("case-accepted-to-resolved", "accepted", "resolved");
});
