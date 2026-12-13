import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACK Weekly observations \u00b7 Viewed proposals declined", async () => {
  await checkWeekStays("delivery-viewed-to-declined", "viewed", "declined");
});
