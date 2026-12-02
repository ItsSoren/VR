export function createMapLoadProfile({now=()=>performance.now(),report=()=>{}}={}){
  let active,last=null;
  return {
    prepared(name,start,pieces){
      active={name,start,pieces,preparationMs:Math.round(now()-start)};
    },
    rendered({pending,images,failed}){
      if(!active)return;
      const elapsed=Math.round(now()-active.start);
      active.firstFrameMs??=elapsed;
      if(pending)return;
      const {start,...summary}=active;
      last={...summary,texturesMs:elapsed,texturesAfterFirstFrameMs:elapsed-active.firstFrameMs,images,failed};
      active=null;report(last);
    },
    cancel(){active=null;last=null;},
    get active(){return Boolean(active);},
    get last(){return last;},
  };
}
