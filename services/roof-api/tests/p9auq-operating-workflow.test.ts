import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUQ Record week comparison \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkRecordWeeks("package-draft-open", "draft", null);
});
