import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9QB Weekly comparison \u00b7 Time to assemble an accounting handoff", async () => {
  await checkOperatingWeeks("package-draft-to-in-review", "draft", "in_review");
});
