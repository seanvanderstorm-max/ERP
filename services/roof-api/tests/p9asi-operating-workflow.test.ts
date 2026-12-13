import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASI Record week comparison \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkRecordWeeks("issue-processing-to-acknowledged", "processing", "acknowledged");
});
