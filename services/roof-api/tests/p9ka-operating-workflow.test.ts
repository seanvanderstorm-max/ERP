import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KA Time to record successful supplier dispatch", async () => {
  await checkBaseline("issue-processing-to-sent", {"from": "processing", "to": "sent", "title": "Time to record successful supplier dispatch"});
});
