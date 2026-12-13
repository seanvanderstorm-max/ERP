import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADC Weekly observations \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkWeekStays("issue-processing-to-acknowledged", "processing", "acknowledged");
});
