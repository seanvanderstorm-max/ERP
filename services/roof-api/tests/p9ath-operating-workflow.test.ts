import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATH Record week comparison \u00b7 Installed progress awaiting verification", async () => {
  await checkRecordWeeks("progress-in-review-open", "in_review", null);
});
