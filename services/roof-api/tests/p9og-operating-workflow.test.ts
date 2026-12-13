import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OG Weekly comparison \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkOperatingWeeks("case-accepted-to-resolved", "accepted", "resolved");
});
