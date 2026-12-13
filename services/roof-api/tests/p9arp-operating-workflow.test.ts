import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARP Record week comparison \u00b7 Time from proposal view to signature", async () => {
  await checkRecordWeeks("delivery-viewed-to-executed", "viewed", "executed");
});
