import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VM Target history \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkTargetHistory("issue-processing-to-acknowledged", "processing", "acknowledged");
});
