import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TW Time target review \u00b7 Time to assemble an accounting handoff", async () => {
  await checkTimeTarget("package-draft-to-in-review", "draft", "in_review");
});
