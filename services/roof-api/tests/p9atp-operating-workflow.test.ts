import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATP Record week comparison \u00b7 Unsubmitted closeout packets", async () => {
  await checkRecordWeeks("closeout-draft-open", "draft", null);
});
