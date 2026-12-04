import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {drawQuickSettings,panelButtonAt} from '../gorilla-lab/vr-settings-panel.js';

test('VR quick settings expose direct modes and large disjoint ray targets',()=>{
  const items=[],calls=[];
  const ctx={fillText(){},fillRect(){}};
  const actions=Object.fromEntries(['travel','speed','volume','preset','turn','recenter','close']
    .map(name=>[name,arg=>calls.push([name,arg])]));
  drawQuickSettings(ctx,(x,y,w,h,label,action)=>items.push({x,y,w,h,label,action}),{
    travel:1,speed:'1,8 m/s',stepVolume:'5/10',quality:'Q4',preset:'Équilibré',turnWithPanel:true,
  },actions);
  for(const item of items){
    assert.ok(item.w>=44&&item.h>=44&&item.x>=0&&item.y>=0&&item.x+item.w<=640&&item.y+item.h<=652);
    assert.equal(panelButtonAt(items,item.x+item.w/2,item.y+item.h/2),item);
    assert.ok(items.every(other=>other===item||item.x+item.w<=other.x||other.x+other.w<=item.x||
      item.y+item.h<=other.y||other.y+other.h<=item.y));
  }
  for(const label of ['Joystick','Téléportation','Recentrer','Reprendre'])items.find(item=>item.label===label).action();
  assert.deepEqual(calls,[['travel',2],['travel',3],['recenter',undefined],['close',undefined]]);
  assert.equal(panelButtonAt(items,0,0),undefined);
});
