import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9QE Weekly comparison \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkOperatingWeeks("package-draft-open", "draft", null);
});
