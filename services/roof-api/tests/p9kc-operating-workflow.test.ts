import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KC Orders with uncertain supplier dispatch", async () => {
  await checkBaseline("issue-uncertain-open", {"from": "uncertain", "to": null, "title": "Orders with uncertain supplier dispatch"});
});
