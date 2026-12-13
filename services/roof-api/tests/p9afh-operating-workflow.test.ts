import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFH Weekly observations \u00b7 Time to assemble an accounting handoff", async () => {
  await checkWeekStays("package-draft-to-in-review", "draft", "in_review");
});
