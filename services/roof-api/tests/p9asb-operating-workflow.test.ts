import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASB Record week comparison \u00b7 Unrecovered takeoff failures", async () => {
  await checkRecordWeeks("takeoff-failed-open", "failed", null);
});
