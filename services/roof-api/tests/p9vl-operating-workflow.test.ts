import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VL Target history \u00b7 Time to record successful supplier dispatch", async () => {
  await checkTargetHistory("issue-processing-to-sent", "processing", "sent");
});
