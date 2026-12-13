import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ANA Weekly record summary \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeeklyRecordSummary("package-draft-open", "draft", null);
});
