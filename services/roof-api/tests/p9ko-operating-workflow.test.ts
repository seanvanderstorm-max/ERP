import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KO Time to submit a crew plan", async () => {
  await checkBaseline("plan-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a crew plan"});
});
