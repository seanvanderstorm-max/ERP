import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NY Weekly comparison \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkOperatingWeeks("issue-sent-open", "sent", null);
});
