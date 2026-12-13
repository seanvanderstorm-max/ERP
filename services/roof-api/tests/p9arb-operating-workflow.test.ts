import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARB Record week comparison \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkRecordWeeks("estimate-draft-open", "draft", null);
});
