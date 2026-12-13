import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASA Record week comparison \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkRecordWeeks("takeoff-review-ready-open", "review_ready", null);
});
