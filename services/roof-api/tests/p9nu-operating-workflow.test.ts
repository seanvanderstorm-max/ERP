import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NU Weekly comparison \u00b7 Time to queue an authorized supplier order", async () => {
  await checkOperatingWeeks("issue-authorized-to-queued", "authorized", "queued");
});
