import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARS Record week comparison \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkRecordWeeks("delivery-viewed-open", "viewed", null);
});
