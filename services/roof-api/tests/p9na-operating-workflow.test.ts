import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NA Weekly comparison \u00b7 Time to authorize a prepared delivery", async () => {
  await checkOperatingWeeks("delivery-prepared-to-authorized", "prepared", "authorized");
});
