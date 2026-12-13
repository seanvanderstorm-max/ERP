import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKS Weekly record summary \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkWeeklyRecordSummary("issue-processing-to-acknowledged", "processing", "acknowledged");
});
