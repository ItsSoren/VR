import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {touchStick} from '../gorilla-lab/flat-controls.js';

test('touch movement filters jitter and caps diagonal speed',()=>{
  const movement={x:0,z:0};
  assert.deepEqual(touchStick(3,-4,movement),{x:0,z:-0});
  assert.deepEqual(touchStick(0,-29,movement),{x:0,z:-.5});
  touchStick(90,-90,movement);
  assert.ok(Math.abs(Math.hypot(movement.x,movement.z)-1)<1e-10);
  assert.deepEqual(touchStick(0,0,movement),{x:0,z:0});
});
