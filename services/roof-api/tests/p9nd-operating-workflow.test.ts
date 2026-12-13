import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9ND Weekly comparison \u00b7 Time from proposal view to signature", async () => {
  await checkOperatingWeeks("delivery-viewed-to-executed", "viewed", "executed");
});
