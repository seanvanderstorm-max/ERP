import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PD Weekly comparison \u00b7 Unsubmitted closeout packets", async () => {
  await checkOperatingWeeks("closeout-draft-open", "draft", null);
});
