import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WT Target history \u00b7 Unsubmitted closeout packets", async () => {
  await checkTargetHistory("closeout-draft-open", "draft", null);
});
