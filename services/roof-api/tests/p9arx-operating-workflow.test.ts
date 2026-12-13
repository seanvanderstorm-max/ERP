import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARX Record week comparison \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkRecordWeeks("takeoff-intake-to-review-ready", "intake", "review_ready");
});
