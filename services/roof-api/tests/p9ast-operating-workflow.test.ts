import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AST Record week comparison \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkRecordWeeks("case-accepted-open", "accepted", null);
});
