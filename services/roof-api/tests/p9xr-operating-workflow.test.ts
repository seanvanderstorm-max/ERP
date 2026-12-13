import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XR Target history \u00b7 Time to assemble an accounting handoff", async () => {
  await checkTargetHistory("package-draft-to-in-review", "draft", "in_review");
});
