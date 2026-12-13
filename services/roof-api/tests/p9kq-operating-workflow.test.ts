import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KQ Crew plans returned for revision", async () => {
  await checkBaseline("plan-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Crew plans returned for revision"});
});
