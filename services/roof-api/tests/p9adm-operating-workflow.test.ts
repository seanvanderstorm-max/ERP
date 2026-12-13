import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADM Weekly observations \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkWeekStays("case-accepted-to-resolved", "accepted", "resolved");
});
