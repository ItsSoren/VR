import {Vector3} from 'three';

const spacing=.72, clearance=.22, bodyHeight=.64, maxNodes=1050;
const neighbors=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const key=(x,z)=>x+','+z;

function push(heap,node){
  let i=heap.length;
  heap.push(node);
  while(i>0){
    const parent=(i-1)>>1;
    if(heap[parent].priority<=node.priority)break;
    heap[i]=heap[parent];i=parent;
  }
  heap[i]=node;
}

function pop(heap){
  const first=heap[0],last=heap.pop();
  if(!heap.length)return first;
  let i=0;
  while(i*2+1<heap.length){
    let child=i*2+1;
    if(child+1<heap.length&&heap[child+1].priority<heap[child].priority)child++;
    if(heap[child].priority>=last.priority)break;
    heap[i]=heap[child];i=child;
  }
  heap[i]=last;
  return first;
}

export function createCreatureNavigation(query){
  const from=new Vector3(),to=new Vector3();
  function traverse(start,x,z,boxes){
    const length=Math.hypot(x-start.x,z-start.z);
    const steps=Math.max(1,Math.ceil(length/.32));
    from.set(start.x,start.y+bodyHeight,start.z);
    for(let i=1;i<=steps;i++){
      const t=i/steps,sx=start.x+(x-start.x)*t,sz=start.z+(z-start.z)*t;
      const y=query.floor(sx,from.y-bodyHeight,sz,boxes,.45);
      if(!Number.isFinite(y)||y-(from.y-bodyHeight)>.27)return undefined;
      to.set(sx,y+bodyHeight,sz);
      if(query.blocked(from,to,boxes,clearance))return undefined;
      from.copy(to);
    }
    return from.y-bodyHeight;
  }
  function direct(start,target,boxes){
    return horizontal(start,target)<22&&traverse(start,target.x,target.z,boxes)!==undefined;
  }
  function route(start,target,boxes){
    const distance=horizontal(start,target),first={ix:0,iz:0,x:start.x,y:start.y,z:start.z,cost:0,priority:distance};
    const heap=[first],visited=new Map([['0,0',first]]);
    let nearest=first,remaining=distance,finished;
    const limit=Math.min(32,Math.max(8,distance+7));
    for(let checked=0;heap.length&&checked<maxNodes;checked++){
      const current=pop(heap);
      if(visited.get(key(current.ix,current.iz))!==current)continue;
      const gap=horizontal(current,target);
      if(gap<remaining){nearest=current;remaining=gap;}
      if(gap<=spacing*1.1&&direct(current,target,boxes)){finished=current;break;}
      for(const [dx,dz] of neighbors){
        const ix=current.ix+dx,iz=current.iz+dz,id=key(ix,iz);
        const x=start.x+ix*spacing,z=start.z+iz*spacing;
        if(Math.hypot(ix,iz)*spacing>limit)continue;
        const move=spacing*Math.hypot(dx,dz),prior=visited.get(id);
        if(prior&&prior.cost<=current.cost+move)continue;
        const y=traverse(current,x,z,boxes);
        if(y===undefined)continue;
        const cost=current.cost+move+Math.abs(y-current.y)*.45;
        if(prior&&prior.cost<=cost)continue;
        const node={ix,iz,x,y,z,cost,priority:cost+Math.hypot(x-target.x,z-target.z),parent:current};
        visited.set(id,node);push(heap,node);
      }
    }
    if(!finished&&distance-remaining<spacing)return null;
    const path=[];
    for(let node=finished??nearest;node.parent;node=node.parent)path.unshift({x:node.x,y:node.y,z:node.z});
    return path;
  }
  return {direct,route};
}
