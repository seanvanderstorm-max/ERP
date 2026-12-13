import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NN Weekly comparison \u00b7 Takeoff processing failures after intake", async () => {
  await checkOperatingWeeks("takeoff-intake-to-failed", "intake", "failed");
});
