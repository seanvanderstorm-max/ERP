import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AON Weekly record search \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkWeeklyRecordSearch("issue-processing-to-acknowledged", "processing", "acknowledged");
});
