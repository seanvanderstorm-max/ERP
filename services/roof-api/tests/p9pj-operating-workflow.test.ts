import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PJ Weekly comparison \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkOperatingWeeks("source-draft-open", "draft", null);
});
