import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NW Weekly comparison \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkOperatingWeeks("issue-processing-to-acknowledged", "processing", "acknowledged");
});
