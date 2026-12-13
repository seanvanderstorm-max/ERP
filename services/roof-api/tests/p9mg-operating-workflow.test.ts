import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MG Time to assemble an accounting handoff", async () => {
  await checkBaseline("package-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to assemble an accounting handoff"});
});
