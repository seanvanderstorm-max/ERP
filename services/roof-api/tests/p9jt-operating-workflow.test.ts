import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JT Takeoffs awaiting quantity review", async () => {
  await checkBaseline("takeoff-review-ready-open", {"from": "review_ready", "to": null, "title": "Takeoffs awaiting quantity review"});
});
