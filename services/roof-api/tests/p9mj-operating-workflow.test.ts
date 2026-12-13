import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MJ Accounting handoffs awaiting submission", async () => {
  await checkBaseline("package-draft-open", {"from": "draft", "to": null, "title": "Accounting handoffs awaiting submission"});
});
