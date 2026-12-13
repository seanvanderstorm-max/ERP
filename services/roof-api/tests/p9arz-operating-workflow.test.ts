import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARZ Record week comparison \u00b7 Takeoff processing failures after intake", async () => {
  await checkRecordWeeks("takeoff-intake-to-failed", "intake", "failed");
});
