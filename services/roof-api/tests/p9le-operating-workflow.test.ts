import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LE Punch evidence awaiting a reviewer", async () => {
  await checkBaseline("punch-in-review-open", {"from": "in_review", "to": null, "title": "Punch evidence awaiting a reviewer"});
});
