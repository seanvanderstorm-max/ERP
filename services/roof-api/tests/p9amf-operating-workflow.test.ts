import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMF Weekly record summary \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeeklyRecordSummary("source-draft-open", "draft", null);
});
