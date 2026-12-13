import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATC Record week comparison \u00b7 Daily field reports awaiting submission", async () => {
  await checkRecordWeeks("field-draft-open", "draft", null);
});
