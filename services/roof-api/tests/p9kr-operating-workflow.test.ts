import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KR Crew plans awaiting scheduling approval", async () => {
  await checkBaseline("plan-in-review-open", {"from": "in_review", "to": null, "title": "Crew plans awaiting scheduling approval"});
});
