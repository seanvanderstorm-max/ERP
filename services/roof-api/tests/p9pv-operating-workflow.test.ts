import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PV Weekly comparison \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkOperatingWeeks("variance-in-review-open", "in_review", null);
});
