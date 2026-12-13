import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JQ Time to produce a reviewable takeoff", async () => {
  await checkBaseline("takeoff-intake-to-review-ready", {"from": "intake", "to": "review_ready", "title": "Time to produce a reviewable takeoff"});
});
