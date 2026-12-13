import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NV Weekly comparison \u00b7 Time to record successful supplier dispatch", async () => {
  await checkOperatingWeeks("issue-processing-to-sent", "processing", "sent");
});
