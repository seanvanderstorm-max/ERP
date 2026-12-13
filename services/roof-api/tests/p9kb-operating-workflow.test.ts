import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KB Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkBaseline("issue-processing-to-acknowledged", {"from": "processing", "to": "acknowledged", "title": "Time from supplier dispatch attempt to acknowledgement"});
});
