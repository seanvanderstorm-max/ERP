import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NI Weekly comparison \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkOperatingWeeks("contract-accepted-to-converted", "accepted", "converted");
});
