import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KJ Time to submit a supplier discrepancy", async () => {
  await checkBaseline("case-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a supplier discrepancy"});
});
