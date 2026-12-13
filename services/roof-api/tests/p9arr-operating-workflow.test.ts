import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARR Record week comparison \u00b7 Sent proposals awaiting a first response", async () => {
  await checkRecordWeeks("delivery-sent-open", "sent", null);
});
