import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATI Record week comparison \u00b7 Time to submit punch item evidence", async () => {
  await checkRecordWeeks("punch-draft-to-in-review", "draft", "in_review");
});
