import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBY Weekly total reconciliation \u00b7 Variance explanations still in preparation", async () => {
  await checkMovementTotals("variance-draft-open", "draft", null);
});
