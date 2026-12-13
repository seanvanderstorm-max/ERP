import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMS Weekly record summary \u00b7 Variance explanations still in preparation", async () => {
  await checkWeeklyRecordSummary("variance-draft-open", "draft", null);
});
