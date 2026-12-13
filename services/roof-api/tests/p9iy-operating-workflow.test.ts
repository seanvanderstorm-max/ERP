import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IY Prepared proposals reopened for revision", async () => {
  await checkBaseline("proposal-prepared-to-draft", {"from": "prepared", "to": "draft", "title": "Prepared proposals reopened for revision"});
});
