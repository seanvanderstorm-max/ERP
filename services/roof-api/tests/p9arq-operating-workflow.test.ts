import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARQ Record week comparison \u00b7 Viewed proposals declined", async () => {
  await checkRecordWeeks("delivery-viewed-to-declined", "viewed", "declined");
});
