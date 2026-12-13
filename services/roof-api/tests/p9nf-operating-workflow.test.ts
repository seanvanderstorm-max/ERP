import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NF Weekly comparison \u00b7 Sent proposals awaiting a first response", async () => {
  await checkOperatingWeeks("delivery-sent-open", "sent", null);
});
