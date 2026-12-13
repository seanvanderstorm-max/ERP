import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MH Time to accept an accounting handoff", async () => {
  await checkBaseline("package-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to accept an accounting handoff"});
});
