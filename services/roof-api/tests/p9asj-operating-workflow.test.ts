import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASJ Record week comparison \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkRecordWeeks("issue-uncertain-open", "uncertain", null);
});
