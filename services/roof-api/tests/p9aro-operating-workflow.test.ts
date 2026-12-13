import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARO Record week comparison \u00b7 Time to first recorded proposal view", async () => {
  await checkRecordWeeks("delivery-sent-to-viewed", "sent", "viewed");
});
