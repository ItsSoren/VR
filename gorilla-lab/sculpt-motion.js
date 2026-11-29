export function defaultSculptClips(){
  const frame=(duration,arm=0,leg=0,lean=0,head=0)=>({
    duration,pose:Array.from({length:20},(_,i)=>[
      i===0?lean:i===1?head:i===2?arm:i===11?-arm:i===8?leg:i===17?-leg:0,0,0,
    ]),
  });
  return [
    [frame(1,0,0,1,-3),frame(1,0,0,-1,3)],
    [frame(.34,24,-19),frame(.34,-24,19)],
    [frame(.21,36,-30,-9),frame(.21,-36,30,-9)],
    [frame(.14,0,0,-11,12),frame(.32,22,-13,20,-12),frame(.60)],
  ];
}
