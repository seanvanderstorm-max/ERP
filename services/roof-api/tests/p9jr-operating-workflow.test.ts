import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JR Time to verify extracted quantities", async () => {
  await checkBaseline("takeoff-review-ready-to-reviewed", {"from": "review_ready", "to": "reviewed", "title": "Time to verify extracted quantities"});
});
