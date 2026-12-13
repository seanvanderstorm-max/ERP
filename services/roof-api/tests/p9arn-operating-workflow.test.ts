import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARN Record week comparison \u00b7 Time from authorization to sending", async () => {
  await checkRecordWeeks("delivery-authorized-to-sent", "authorized", "sent");
});
