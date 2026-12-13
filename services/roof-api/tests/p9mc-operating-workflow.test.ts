import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MC Time to submit an invoice match", async () => {
  await checkBaseline("match-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit an invoice match"});
});
