import * as T from 'three';
import {createCreatureNavigation} from './creature-navigation.js';
import {reactionDirection,reactionInZone,reactionEnd} from './sculpt-reactions.js';
import {createSculptContactQueries} from './sculpt-contacts.js';
import {sculptBones,playSculptClip} from './sculpt-rig.js';
import {pickSculptVariant,sculptFrames,defaultSculptClips,sculptLoop,sculptGroup,sculptGroups} from './sculpt-motion.js';
import {clipDuration,fitSculptPreset} from './sculpt-timeline.js';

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
          !box.isHole?.(sample.x,sample.z)&&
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
        if(x<box.xMin||x>box.xMax||z<box.zMin||z>box.zMax||box.isHole?.(x,z))continue;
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
  const signals=new Map(),interactions=new Map();
  const entities=[],protectedPlayers=new Map(),footsteps=new Map(),query=createEntityQueries();
  const eyes=new T.Vector3(),target=new T.Vector3(),direction=new T.Vector3(),next=new T.Vector3();
  const contacts=createSculptContactQueries(),contactPoint=new T.Vector3();
  const interactionRay=new T.Ray(),interactionCenter=new T.Vector3(),interactionHit=new T.Vector3();
  const interactionTarget=new T.Sphere(interactionCenter);
  const navigation=createCreatureNavigation(query);
  let accumulator=0,time=0,pathBudget=0;
  const entityScale=e=>{
    const raw=Number.isFinite(e?.scale)?e.scale:e?.definition?.scale;
    return Number.isFinite(raw)?Math.max(.1,Math.min(10,raw)):1;
  };
  function set(definitions){
    entities.length=0;signals.clear();interactions.clear();protectedPlayers.clear();footsteps.clear();accumulator=time=0;
    for(const p of definitions)entities.push({id:p.id,definition:p,x:p.x,y:p.y,z:p.z,yaw:p.yaw*Math.PI/180,
      scale:Number.isFinite(p.scale)?Math.max(.1,Math.min(10,p.scale)):1,
      contactRig:p.sculpt?.contacts?.length?sculptBones(p.sculpt):null,
      reactionStates:p.sculpt?.reactions?.map(()=>({inside:new Set(),seen:new Set(),nextAt:0})),
      waypoint:0,state:entityState.patrol,holdUntil:0,searchUntil:0,lookAt:0,seen:null,memory:null,caught:0,captureSeq:0,strike:null,fallSpeed:0,avoid:0,animationGroup:-1});
  }
  function interact(origin,direction,player,boxes){
    if(direction.lengthSq()<1e-8)return false;
    interactionRay.origin.copy(origin);
    interactionRay.direction.copy(direction).normalize();
    let nearest=null,best=Infinity;
    for(const entity of entities){
      if(entity.sequence||interactions.has(entity))continue;
      const rules=entity.definition.sculpt?.reactions;
      if(!rules?.length)continue;
      for(const [index,rule] of rules.entries()){
        if(rule.type!=='use'||!rule.actions.length||time<entity.reactionStates[index].nextAt||
          !reactionInZone(rule,entity,player))continue;
        const [x,y,z]=rule.center,c=Math.cos(entity.yaw),s=Math.sin(entity.yaw),sc=entityScale(entity);
        interactionCenter.set(entity.x+(x*c+z*s)*sc,entity.y+y*sc,entity.z+(-x*s+z*c)*sc);
        interactionTarget.radius=Math.min(.5,rule.radius)*sc;
        const hit=interactionRay.intersectSphere(interactionTarget,interactionHit);
        if(!hit)continue;
        const distance=interactionRay.origin.distanceTo(hit);
        if(distance>=best)continue;
        interactionRay.closestPointToPoint(interactionCenter,interactionHit);
        if(query.blocked(interactionRay.origin,interactionHit,boxes))continue;
        best=distance;nearest={entity,index};
      }
    }
    if(!nearest)return false;
    interactions.set(nearest.entity,{index:nearest.index,playerId:player.id});
    return true;
  }
  function targetVisible(e,p,boxes,radius,peripheral){
    const horizontal=distance(e,p),sc=entityScale(e);
    if(horizontal>radius||Math.abs(p.y-e.y-.8*sc)>(e.definition.sightVertical??1.2)||
      (peripheral&&horizontal>(e.definition.look==='larry'?3.4:1.05)&&Math.abs(turn(e.yaw,face(p.x-e.x,p.z-e.z)))>1.18))return false;
    eyes.set(e.x,e.y+1.02*sc,e.z);target.set(p.x,p.y,p.z);
    return !query.blocked(eyes,target,boxes);
  }
  function withinHitbox(e,p){
    const sculpt=e.definition.sculpt,box=sculpt?.hitbox,sc=entityScale(e);
    return !sculpt?.contacts?.length&&box&&distance(e,p)<=box.radius*sc&&p.y>=e.y+box.base*sc&&p.y<=e.y+(box.base+box.height)*sc;
  }
  function clearContact(e,p,boxes){
    if(e.contactRig)return false;
    const sc=entityScale(e);
    if(!e.definition.sculpt?.hitbox)
      return distance(e,p)<.52*sc&&targetVisible(e,p,boxes,.55*sc,false);
    if(!withinHitbox(e,p))return false;
    const box=e.definition.sculpt.hitbox;
    eyes.set(e.x,e.y+(box.base+box.height*.5)*sc,e.z);target.set(p.x,p.y,p.z);
    return !query.blocked(eyes,target,boxes);
  }
  function overlapsEntity(entity,position){
    const mySc=entityScale(entity);
    return entities.some(other=>{
      if(other===entity||!(other.definition.entityCollision||entity.definition.entityCollision))return false;
      const avgSc=(mySc+entityScale(other))*.5;
      return Math.abs(other.y-(position.y-.64*mySc))<1.6*avgSc&&distance(other,position)<Math.min(.68*avgSc,distance(other,entity));
    });
  }
  function routeGoal(e,goal,boxes){
    if(e.definition.flying||distance(e,goal)<.35)return goal;
    if(e.state===entityState.patrol||e.state===entityState.search&&!e.navigation?.path?.length){
      e.navigation=null;
      return goal;
    }
    const prior=e.navigation;
    if(!prior||distance(prior.goal,goal)>1.05||Math.abs((prior.goal.y??e.y)-(goal.y??e.y))>.7){
      e.navigation={goal:{x:goal.x,y:goal.y,z:goal.z},checkAt:0,progressAt:time,x:e.x,z:e.z,path:null,failures:0};
    }
    const nav=e.navigation;
    if(distance(nav,e)>.26){nav.x=e.x;nav.z=e.z;nav.progressAt=time;nav.failures=0;}
    const stuck=time-nav.progressAt>.85;
    if(nav.path?.length&&distance(e,nav.path[0])<.24)nav.path.shift();
    if(time>=nav.checkAt){
      const clear=navigation.direct(e,goal,boxes);
      if(clear){nav.path=null;nav.failures=0;nav.checkAt=time+.46;}
      else if((!nav.path?.length||stuck)&&pathBudget>0){
        pathBudget--;
        nav.path=navigation.route(e,goal,boxes);
        nav.checkAt=time+.58;
        if(!nav.path?.length)nav.failures++;
        if(nav.failures>=2&&e.definition.blockedPolicy==='abandon'&&
          (e.state===entityState.chase||e.state===entityState.search)){
          e.state=entityState.patrol;e.seen=null;e.memory=null;e.navigation=null;e.ignoreUntil=time+3;
          return null;
        }
      }else nav.checkAt=time+.28;
    }
    return nav.path?.[0]??goal;
  }
  function move(e,goal,boxes,velocity,wanderRadius=0){
    goal=routeGoal(e,goal,boxes);
    if(!goal)return;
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
      if(query.blocked(eyes,next,boxes,.21)||overlapsEntity(e,next))continue;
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
    if(!sculpt||e.sequence)return;
    const alerted=(e.alertUntil??0)>time;
    if(!sculpt.variantClips&&!sculpt.motionGroups&&!alerted&&!e.contactRig&&!sculpt.reactions?.length){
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
    const duration=frames.length?clipDuration(frames):sculpt.clipOptions?.[slot]?.duration??clipDuration(fallbackClips[sculptGroups[group][0]]);
    if(e.animationSlot!==slot)e.animationSince=time;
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
  function contactVolume(e,player,boxes,selected=-1){
    contactPoint.set(player.x,player.y,player.z);
    return contacts.contact(e.definition.sculpt.contacts,e.contactRig.bones,e,contactPoint,(a,b)=>!query.blocked(a,b,boxes),selected);
  }
  function updateContactPose(e){
    const sculpt=e.definition.sculpt,slot=e.animationSlot??0,group=sculptGroup(slot,sculpt);
    const frames=sculptFrames(sculpt,slot),preset=fallbackClips[slot]??fallbackClips[sculptGroups[group][0]];
    const duration=sculpt.clipOptions?.[slot]?.duration;
    e.animationTime=time-(e.animationSince??0);
    playSculptClip(e.contactRig,frames.length?frames:duration?fitSculptPreset(preset,duration):preset,e.animationTime,sculptLoop(sculpt,slot));
    e.contactRig.root.updateMatrixWorld(true);
  }
  function react(e,seen,articulated=false){
    const d=e.definition;
    const kills=d.sculpt?.contact!=='animate';
    e.state=entityState.caught;
    if(!articulated&&distance(e,seen)>.001)e.yaw=face(seen.x-e.x,seen.z-e.z);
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
  }
  function updateReaction(e,players,boxes){
    const rules=e.definition.sculpt?.reactions;
    if(!rules?.length)return false;
    if(e.sequence){
      const {rule,start,end}=e.sequence,elapsed=time-start;
      const animation=rule.actions.findLast(action=>action.type==='animation'&&action.at<=elapsed&&elapsed<action.at+action.duration);
      if(animation){
        const since=start+animation.at;
        if(e.animationSlot!==animation.slot||e.animationSince!==since){
          e.animationSlot=animation.slot;e.animationSince=since;
        }
      }else if(e.animationSlot!==0){e.animationSlot=0;e.animationSince=time;}
      if(time<end)return true;
      e.sequence=null;e.animationGroup=-1;
    }
    if(e.contactRig)updateContactPose(e);
    const request=interactions.get(e);
    for(const [index,rule] of rules.entries()){
      if(!rule.actions.length)continue;
      const state=e.reactionStates[index],inside=state.seen;
      inside.clear();
      let candidate;
      if(request?.index===index&&time>=state.nextAt){
        candidate=players.find(player=>player.id===request.playerId);
      }else if(rule.type==='signal'){
        const sender=signals.get(rule.channel);
        if(sender!==undefined&&time>=state.nextAt)candidate=players.find(player=>player.id===sender);
      }else if(rule.type!=='use')for(const player of players){
        let matches;
        if(rule.type==='contact'){
          const {side}=reactionDirection(e,player);
          matches=(rule.direction==='any'||rule.direction===side)&&(e.contactRig?
            contactVolume(e,player,boxes,rule.contact)>=0:clearContact(e,player,boxes));
        }else{
          matches=reactionInZone(rule,e,player);
          if(matches&&rule.type==='proximity'){
            eyes.set(e.x,e.y+.75*entityScale(e),e.z);target.set(player.x,player.y,player.z);
            matches=!query.blocked(eyes,target,boxes);
          }
        }
        if(!matches)continue;
        inside.add(player.id);
        if(!candidate&&time>=state.nextAt&&(rule.type==='proximity'||!state.inside.has(player.id)))candidate=player;
      }
      state.seen=state.inside;state.inside=inside;
      if(!candidate||(request&&request.index!==index))continue;
      const end=time+reactionEnd(rule);
      state.nextAt=end+rule.cooldown;
      e.sequence={rule,start:time,end};e.holdUntil=end;
      e.caught=candidate.id;e.captureSeq=e.captureSeq%999+1;e.reactionRule=index+1;
      e.animationGroup=-1;
      const first=rule.actions.findLast(action=>action.type==='animation'&&action.at===0);
      e.animationSlot=first?.slot??0;e.animationSince=time;
      onCapture(candidate,e);
      return true;
    }
    return false;
  }
  function step(e,players,boxes,online){
    if(online&&e.definition.hostKiller){
      const host=players.find(p=>p.id===0);
      if(!host)return;
      e.x=host.x;e.y=host.y-1.3;e.z=host.z;e.yaw=host.yaw;
      if(time<e.holdUntil)return;
      e.state=entityState.patrol;
      for(const p of players){
        if(p.id===0||protectedPlayers.has(p.id)||distance(host,p)>.85||Math.abs(host.y-p.y)>1.1)continue;
        eyes.set(host.x,host.y,host.z);target.set(p.x,p.y,p.z);
        if(query.blocked(eyes,target,boxes))continue;
        e.caught=p.id;e.captureSeq=e.captureSeq%999+1;e.state=entityState.caught;
        e.holdUntil=time+1.5;protectedPlayers.set(p.id,time+4);onCapture(p,e);break;
      }
      return;
    }
    const {definition:d}=e;
    if(!d.flying&&!d.fixed){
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
    if(updateReaction(e,players,boxes)||time<e.holdUntil||d.fixed)return;
    if(d.freezeGaze&&players.some(p=>Number.isFinite(p.yaw)&&
      Math.abs(turn(p.yaw,face(e.x-p.x,e.z-p.z)))<.72&&targetVisible(e,p,boxes,d.sight,false)))return;
    if((e.alertUntil??0)>time){
      e.yaw+=turn(e.yaw,face(e.memory.x-e.x,e.memory.z-e.z))*.48;
      return;
    }
    if(e.state===entityState.caught){e.state=entityState.patrol;e.memory=null;e.seen=null;}
    const targets=d.passive||time<(e.ignoreUntil??0)?[]:players;
    const reachable=p=>!d.leash||distance(d,p)<=d.leash;
    if(e.contactRig&&!d.sculpt?.reactions?.length){
      updateContactPose(e);
      for(const player of targets){
        if(!reachable(player)||(protectedPlayers.get(player.id)??0)>time||distance(e,player)>12*entityScale(e))continue;
        if(contactVolume(e,player,boxes)>=0){react(e,player,true);return;}
      }
    }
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
      if(!d.sculpt?.reactions?.length&&(protectedPlayers.get(seen.id)??0)<=time&&clearContact(e,seen,boxes)){
        react(e,seen);
        return;
      }
      move(e,seen,boxes,d.speed*(d.chaseSpeed??1.65));
      return;
    }
    if(e.state===entityState.chase){
      e.state=entityState.search;e.searchUntil=time+(e.navigation?.path?.length?8:2.6);
    }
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
  return {set,poses:entities,interact,signal(channel,playerId){
    if(channel&&signals.size<32)signals.set(channel,playerId);
  },update(dt,players,boxes,online=false){
    accumulator=Math.min(accumulator+dt,tick*3);
    while(accumulator>=tick){
      accumulator-=tick;time+=tick;pathBudget=2;
      for(const [id,until] of protectedPlayers)if(until<=time)protectedPlayers.delete(id);
      if(entities.length)trackFootsteps(players);
      for(const e of entities){
        if(time>=e.holdUntil+3){e.caught=0;e.reactionRule=0;}
        const {x,z}=e;
        step(e,players,boxes,online);
        animate(e,Math.hypot(e.x-x,e.z-z)>.002);
        if(e.contactRig||e.definition.sculpt?.reactions?.length)e.animationTime=time-(e.animationSince??0);
      }
      signals.clear();
      interactions.clear();
    }
  }};
}
