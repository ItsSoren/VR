import * as T from 'three';
import {pickSculptVariant,sculptFrames,defaultSculptClips} from './sculpt-motion.js';
import {clipDuration} from './sculpt-timeline.js';

export const entityState=Object.freeze({patrol:0,chase:1,search:2,caught:3});
const tick=.067;
const fallbackClips=defaultSculptClips();
const yAxis=new T.Vector3(0,1,0);
const turn=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const face=(dx,dz)=>Math.atan2(-dx,-dz);

function createEntityQueries(){
  const ray=new T.Ray(),bounds=new T.Box3(),inverse=new T.Quaternion(),hit=new T.Vector3();
  const from=new T.Vector3(),to=new T.Vector3(),delta=new T.Vector3(),sample=new T.Vector3();
  // Work with the same oriented volumes used by visible map pieces and doors.
  function intersection(a,b,box,padding=0){
    if(!box.quaternion||!box.position||!box.half)return Infinity;
    inverse.copy(box.quaternion).invert();
    ray.origin.copy(a).sub(box.position).applyQuaternion(inverse);
    ray.direction.subVectors(b,a).applyQuaternion(inverse);
    const limit=ray.direction.length();
    if(limit<1e-7)return Infinity;
    ray.direction.multiplyScalar(1/limit);
    bounds.min.copy(box.half).negate().addScalar(-padding);
    bounds.max.copy(box.half).addScalar(padding);
    const point=ray.intersectBox(bounds,hit);
    if(!point)return Infinity;
    const length=point.distanceTo(ray.origin);
    return length<=limit?length:Infinity;
  }
  function blocked(a,b,boxes,padding=0){
    for(const box of boxes){
      if(!box.heightfield){
        if(intersection(a,b,box,padding)<Infinity)return true;
        continue;
      }
      const steps=Math.min(64,Math.max(2,Math.ceil(delta.subVectors(b,a).length()/.23)));
      for(let i=0;i<=steps;i++){
        sample.lerpVectors(a,b,i/steps);
        if(sample.x>=box.xMin&&sample.x<=box.xMax&&sample.z>=box.zMin&&sample.z<=box.zMax&&
          sample.y-box.height(sample.x,sample.z)<padding)return true;
      }
    }
    return false;
  }
  function floor(x,y,z,boxes,drop=.56){
    from.set(x,y+.38,z);to.set(x,y-drop,z);
    let highest=-Infinity;
    for(const box of boxes){
      if(box.heightfield){
        if(x<box.xMin||x>box.xMax||z<box.zMin||z>box.zMax)continue;
        const h=box.height(x,z);
        if(h<=from.y&&h>=to.y)highest=Math.max(highest,h);
      }else{
        const depth=intersection(from,to,box);
        if(depth<Infinity)highest=Math.max(highest,from.y-depth);
      }
    }
    return highest;
  }
  return {blocked,floor};
}

export function createEntitySimulation(onCapture=()=>{}){
  const entities=[],protectedPlayers=new Map(),footsteps=new Map(),query=createEntityQueries();
  const eyes=new T.Vector3(),target=new T.Vector3(),direction=new T.Vector3(),next=new T.Vector3();
  let accumulator=0,time=0;
  function set(definitions){
    entities.length=0;protectedPlayers.clear();footsteps.clear();accumulator=time=0;
    for(const p of definitions)entities.push({id:p.id,definition:p,x:p.x,y:p.y,z:p.z,yaw:p.yaw*Math.PI/180,
      waypoint:0,state:entityState.patrol,holdUntil:0,searchUntil:0,lookAt:0,seen:null,memory:null,caught:0,captureSeq:0,strike:null,fallSpeed:0,avoid:0,animationGroup:-1});
  }
  function targetVisible(e,p,boxes,radius,peripheral){
    const horizontal=distance(e,p);
    if(horizontal>radius||Math.abs(p.y-e.y-.8)>1.2||
      (peripheral&&horizontal>(e.definition.look==='larry'?3.4:1.05)&&Math.abs(turn(e.yaw,face(p.x-e.x,p.z-e.z)))>1.18))return false;
    eyes.set(e.x,e.y+1.02,e.z);target.set(p.x,p.y,p.z);
    return !query.blocked(eyes,target,boxes);
  }
  function withinHitbox(e,p){
    const box=e.definition.sculpt?.hitbox;
    return box&&distance(e,p)<=box.radius&&p.y>=e.y+box.base&&p.y<=e.y+box.base+box.height;
  }
  function clearContact(e,p,boxes){
    if(!e.definition.sculpt?.hitbox)
      return distance(e,p)<.52&&targetVisible(e,p,boxes,.55,false);
    if(!withinHitbox(e,p))return false;
    const box=e.definition.sculpt.hitbox;
    eyes.set(e.x,e.y+box.base+box.height*.5,e.z);target.set(p.x,p.y,p.z);
    return !query.blocked(eyes,target,boxes);
  }
  function move(e,goal,boxes,velocity,wanderRadius=0){
    const vertical=e.definition.flying?Math.max(-1,Math.min(1,((goal.y??e.y)-e.y)/.65)):0;
    const gap=distance(e,goal);
    if(gap<.015){
      if(vertical){
        eyes.set(e.x,e.y+.64,e.z);next.copy(eyes);next.y+=vertical*velocity*tick;
        if(!query.blocked(eyes,next,boxes,.21))e.y=next.y-.64;
      }
      return;
    }
    const heading=face(goal.x-e.x,goal.z-e.z);
    const length=Math.min(gap,velocity*tick);
    eyes.set(e.x,e.y+.64,e.z);
    const side=e.avoid||1;
    for(const offset of [0,.56*side,1.08*side,1.52*side,-.56*side,-1.08*side,-1.52*side]){
      direction.set(0,0,-1).applyAxisAngle(yAxis,heading+offset);
      next.copy(eyes).addScaledVector(direction,length);
      next.y+=vertical*velocity*tick;
      if(wanderRadius&&distance(next,e.definition)>Math.max(wanderRadius,distance(e,e.definition)))continue;
      if(query.blocked(eyes,next,boxes,.21))continue;
      const floor=e.definition.flying?next.y-.64:query.floor(next.x,e.y,next.z,boxes);
      if(!Number.isFinite(floor))continue;
      e.x=next.x;e.y=floor;e.z=next.z;
      if(offset)e.avoid=Math.sign(offset);
      e.yaw+=turn(e.yaw,heading+offset)*.43;
      return;
    }
    e.yaw+=turn(e.yaw,heading)*.37;
  }
  function wander(e,boxes){
    const d=e.definition,radius=d.wanderRadius;
    if(e.wanderGoal&&distance(e,e.wanderGoal)<.26){
      e.wanderGoal=null;e.wanderAfter=time+.45+Math.random()*1.35;
    }
    if(time<(e.wanderAfter??0))return;
    if(!e.wanderGoal||time>=e.wanderExpiry){
      e.wanderGoal=null;
      const ground=e.y;
      eyes.set(e.x,ground+.64,e.z);
      for(let i=0;i<8;i++){
        const angle=Math.random()*Math.PI*2,length=Math.sqrt(Math.random())*radius*.96;
        const x=d.x+Math.cos(angle)*length,z=d.z+Math.sin(angle)*length;
        const y=d.flying?d.y:query.floor(x,ground,z,boxes);
        if(!Number.isFinite(y)||Math.hypot(x-e.x,z-e.z)<.45)continue;
        target.set(x,y+.64,z);
        if(query.blocked(eyes,target,boxes,.22))continue;
        e.wanderGoal={x,y,z};break;
      }
      if(!e.wanderGoal&&distance(e,d)>radius)e.wanderGoal=d;
      if(!e.wanderGoal){e.wanderAfter=time+.8;return;}
      e.wanderExpiry=time+2+distance(e,e.wanderGoal)/d.speed*1.8;
    }
    move(e,e.wanderGoal,boxes,d.speed,radius);
  }
  function animate(e,moved){
    const sculpt=e.definition.sculpt;
    if(!sculpt)return;
    const alerted=(e.alertUntil??0)>time;
    if(!sculpt.variantClips&&!sculpt.motionGroups&&!alerted){
      e.animationSlot=undefined;e.animationGroup=-1;return;
    }
    if(moved)e.movedUntil=time+.24;
    const group=e.state===entityState.caught?3:e.state===entityState.chase?2:
      alerted?5:e.state===entityState.search?4:(e.movedUntil??0)>time?1:0;
    const changed=e.animationGroup!==group;
    if(!changed&&time<e.animationUntil)return;
    const policy=sculpt.motionGroups?.[group];
    const slot=group===3?e.contactSlot:pickSculptVariant(sculpt,group,changed?undefined:e.animationSlot);
    const frames=sculptFrames(sculpt,slot);
    const duration=frames.length?clipDuration(frames):sculpt.clipOptions?.[slot]?.duration??clipDuration(fallbackClips[slot]);
    e.animationGroup=group;e.animationSlot=slot;
    e.animationUntil=group===3||!policy?.shuffle?Infinity:time+duration*policy.repeats;
  }
  function listenForPlayer(e,players,boxes){
    const range=e.definition.hearing??4;
    let heard=null,nearest=range;
    for(const p of players){
      if((protectedPlayers.get(p.id)??0)>time||(footsteps.get(p.id)?.until??0)<=time)continue;
      const gap=distance(e,p);
      if(gap>nearest||!targetVisible(e,p,boxes,range,false))continue;
      heard=p;nearest=gap;
    }
    return heard;
  }
  function trackFootsteps(players){
    const active=new Set();
    for(const p of players){
      active.add(p.id);
      const last=footsteps.get(p.id);
      if(!last){footsteps.set(p.id,{x:p.x,z:p.z,until:0});continue;}
      const moved=distance(last,p);
      if(moved>=.11){
        last.x=p.x;last.z=p.z;
        last.until=moved<1.8?time+.34:0;
      }
    }
    for(const id of footsteps.keys())if(!active.has(id))footsteps.delete(id);
  }
  function step(e,players,boxes){
    const {definition:d}=e;
    if(!d.flying){
      e.fallSpeed=Math.min(24,e.fallSpeed+9.81*tick);
      const depth=e.fallSpeed*tick;
      const floor=query.floor(e.x,e.y,e.z,boxes,Math.max(.065,depth));
      if(Number.isFinite(floor)){e.y=floor;e.fallSpeed=0;}
      else{
        e.y-=depth;
        if(e.y<d.y-60){e.x=d.x;e.y=d.y;e.z=d.z;e.fallSpeed=0;}
        return;
      }
    }
    if(e.strike&&time>=e.strike.time){
      const player=players.find(candidate=>candidate.id===e.strike.id);
      e.strike=null;
      if(player){
        e.caught=player.id;e.captureSeq=e.captureSeq%999+1;
        onCapture(player,e);
      }
    }
    if(time<e.holdUntil)return;
    if((e.alertUntil??0)>time){
      e.yaw+=turn(e.yaw,face(e.memory.x-e.x,e.memory.z-e.z))*.48;
      return;
    }
    if(e.state===entityState.caught){e.state=entityState.patrol;e.memory=null;e.seen=null;}
    const targets=d.passive?[]:players;
    const reachable=p=>!d.leash||distance(d,p)<=d.leash;
    if(time>=e.lookAt){
      e.lookAt=time+.16+(e.id%3)*.016;
      let closest=null,min=Infinity;
      for(const p of targets){
        if(!reachable(p)||(protectedPlayers.get(p.id)??0)>time)continue;
        const range=distance(e,p);
        if(range<min&&(targetVisible(e,p,boxes,d.sight,e.state!==entityState.chase)||
          (withinHitbox(e,p)&&clearContact(e,p,boxes)))){
          min=range;closest=p;
        }
      }
      if(d.look==='larry'&&closest&&e.state!==entityState.chase&&!withinHitbox(e,closest)){
        const angle=face(e.x-closest.x,e.z-closest.z);
        const watched=Math.abs(turn(closest.yaw??angle,angle))<.90;
        if(min>(watched?2.25:6.5))closest=null;
      }
      e.seen=closest?.id??null;
      if(!closest&&e.state===entityState.patrol){
        const heard=listenForPlayer(e,d.leash?targets.filter(reachable):targets,boxes);
        if(heard){
          e.wanderGoal=null;
          e.state=entityState.search;
          e.memory={x:heard.x,y:heard.y,z:heard.z};
          const frames=d.sculpt?sculptFrames(d.sculpt,14):[];
          const duration=frames.length?clipDuration(frames):d.sculpt?.clipOptions?.[14]?.duration??.48;
          e.alertUntil=time+duration;
          e.searchUntil=e.alertUntil+2.6;
          return;
        }
      }
    }
    const seen=e.seen===null?null:targets.find(p=>p.id===e.seen&&reachable(p));
    if(seen){
      e.wanderGoal=null;
      e.state=entityState.chase;
      e.memory={x:seen.x,y:seen.y,z:seen.z};
      if((protectedPlayers.get(seen.id)??0)<=time&&clearContact(e,seen,boxes)){
        const kills=d.sculpt?.contact!=='animate';
        e.state=entityState.caught;
        if(distance(e,seen)>.001)e.yaw=face(seen.x-e.x,seen.z-e.z);
        e.contactSlot=d.sculpt?pickSculptVariant(d.sculpt,3,e.contactSlot):3;
        const frames=d.sculpt?sculptFrames(d.sculpt,e.contactSlot):[];
        const duration=Math.max(frames.length?clipDuration(frames):d.sculpt?.clipOptions?.[e.contactSlot]?.duration??(d.sculpt?clipDuration(fallbackClips[3]):1.25),
          d.sculpt?.screamer?.duration??0);
        e.holdUntil=time+duration;
        protectedPlayers.set(seen.id,time+duration+1.75);
        if(kills&&!d.sculpt?.screamer&&d.look!=='larry'&&frames.length)e.strike={id:seen.id,time:time+Math.min(1,duration*.55)};
        else if(kills||d.sculpt?.screamer){
          e.caught=seen.id;e.captureSeq=e.captureSeq%999+1;
          onCapture(seen,e);
        }
        return;
      }
      move(e,seen,boxes,d.speed*(d.chaseSpeed??1.65));
      return;
    }
    if(e.state===entityState.chase){e.state=entityState.search;e.searchUntil=time+2.6;}
    if(e.state===entityState.search){
      if(time<e.searchUntil){
        if(e.memory&&distance(e,e.memory)>.3)move(e,e.memory,boxes,d.speed);
        else e.yaw+=1.55*tick;
        return;
      }
      e.state=entityState.patrol;e.memory=null;
      if(d.route.length)e.waypoint=d.route.reduce((nearest,p,i)=>distance(e,p)<distance(e,d.route[nearest])?i:nearest,0);
    }
    if(!d.route.length&&d.wanderRadius){wander(e,boxes);return;}
    const point=d.route[e.waypoint]??d;
    if(d.look==='larry'&&e.pauseUntil>time)return;
    if(distance(e,point)<.26&&(!d.flying||Math.abs(e.y-point.y)<.26)){
      if(d.route.length>1){
        if(d.look==='larry'&&e.waypoint%3===0)e.pauseUntil=time+1.3+(e.waypoint%5)*.55;
        e.waypoint=(e.waypoint+1)%d.route.length;
      }
      else e.yaw+=.6*tick;
    }else move(e,point,boxes,d.speed);
  }
  return {set,poses:entities,update(dt,players,boxes){
    accumulator=Math.min(accumulator+dt,tick*3);
    while(accumulator>=tick){
      accumulator-=tick;time+=tick;
      for(const [id,until] of protectedPlayers)if(until<=time)protectedPlayers.delete(id);
      if(entities.length)trackFootsteps(players);
      for(const e of entities){
        if(e.caught&&time>=e.holdUntil+3)e.caught=0;
        const {x,z}=e;
        step(e,players,boxes);
        animate(e,Math.hypot(e.x-x,e.z-z)>.002);
      }
    }
  }};
}
