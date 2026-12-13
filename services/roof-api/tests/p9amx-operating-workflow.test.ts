import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMX Weekly record summary \u00b7 Time to assemble an accounting handoff", async () => {
  await checkWeeklyRecordSummary("package-draft-to-in-review", "draft", "in_review");
});
