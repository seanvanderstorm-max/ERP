import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NX Weekly comparison \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkOperatingWeeks("issue-uncertain-open", "uncertain", null);
});
