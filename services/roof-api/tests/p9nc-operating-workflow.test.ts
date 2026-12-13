import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NC Weekly comparison \u00b7 Time to first recorded proposal view", async () => {
  await checkOperatingWeeks("delivery-sent-to-viewed", "sent", "viewed");
});
