import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NB Weekly comparison \u00b7 Time from authorization to sending", async () => {
  await checkOperatingWeeks("delivery-authorized-to-sent", "authorized", "sent");
});
