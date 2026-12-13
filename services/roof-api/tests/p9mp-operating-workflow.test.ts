import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MP Weekly comparison \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkOperatingWeeks("estimate-draft-open", "draft", null);
});
