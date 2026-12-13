import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LT Time to submit a cost change", async () => {
  await checkBaseline("change-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a cost change"});
});
