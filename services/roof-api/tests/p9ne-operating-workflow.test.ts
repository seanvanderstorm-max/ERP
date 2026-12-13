import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NE Weekly comparison \u00b7 Viewed proposals declined", async () => {
  await checkOperatingWeeks("delivery-viewed-to-declined", "viewed", "declined");
});
