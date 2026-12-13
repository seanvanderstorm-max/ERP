import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQV Weekly record search \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeeklyRecordSearch("package-draft-open", "draft", null);
});
