import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NP Weekly comparison \u00b7 Unrecovered takeoff failures", async () => {
  await checkOperatingWeeks("takeoff-failed-open", "failed", null);
});
