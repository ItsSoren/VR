import {surfaceMaterialPresets} from './surface-materials.js';

// Sharp 256x256 4x4 glazed ceramic tile texture + matching 3D beveled normal map (worldUv aligned -> crisp 22.5cm tiles)
const ceramic='data:image/png;base64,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';
const ceramicNormal='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAAGFklEQVR42u3ascnrMBiGUc+VUjsENI62EWQHlRlDC7hU5U4/dnHB16gP0im+Jt0xLw8meEupd+fcmrd5CM4JQA+hXpde+9RXQr3u/wfBz7+i/xaAGFtP72Pqy7ENB8DPv5r/XwBeae/vdEz/yvNJR/+m/fE7P/+KfgHg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPgFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+Dn/6UAhFJ7zK2nzzH15dx6KfXxYPj5V/TfAnBe+u5T34kfDYCffzX/Nvsrj3NufALgnAA45wTAObdmAEKo16XXPvWVUK97/AnEz7+g/xaAGFtP72Pqy7ENB8DPv5rfh0D8/D4EMgB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH7+nwhAKLXH3Hr6HFNfzq2XUh8Php9/Rf8tAOel7z71nfjRAPj5V/Nvs7/yOOfGJwDOCYBzTgCcc2sGIIR6XXrtU18J9brHn0D8/Av6bwGIsfX0Pqa+HNtwAPz8q/l9CMTP70MgA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPgFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4OcXAAPg5xcAA+DnFwAD4Of/iQCEUnvMrafPMfXl3Hop9fFg+PlX9N8CcF767lPfiR8NgJ9/Nf82+yuPc258AuCcADjnBMA5t2YAQqjXpdc+9ZVQr3v8CcTPv6D/FoAYW0/vY+rLsQ0HwM+/mt+HQPz8PgQyAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfn4BMAB+fgEwAH5+ATAAfv6fCEAotcfcevocU1/OrZdSHw+Gn39F/y0A56XvPvWd+NEA+PlX82+zv/I458YnAM4tfH864HkFAwt9HAAAAABJRU5ErkJggg==';

function seededRng(seed){
  let s=seed>>>0;
  return ()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
}

export function poolRoom(){
  const pieces=[];
  // Megastructure: 144m x 144m (8x8 grid of 18m sectors = 20,736m2) + 36m x 36m Deep Cathedral (1,296m2) => 22,032m2!
  const CELL=18.0, COLS=8, ROWS=8, HALF=COLS*CELL/2; // 72m
  const MAIN_FLOOR=-1.80, DEEP_FLOOR=-4.50, DECK_TOP=.225;
  const CEIL_BOT=6.30, CEIL_TOP=6.75, CATH_BOT=10.80, CATH_TOP=11.25;
  const UV_SCALE=.346; // 2.6 * 0.346 = 0.90m per 4x4 repeat -> crisp 22.5cm glazed ceramic tiles
  const rng=seededRng(404113);

  const glazed=(color='#eef3f2',roughness=.24)=>({...surfaceMaterialPresets.ceramic,name:'Céramique bassin',color,roughness,clearcoat:.82,clearcoatRoughness:.13});
  const brushedMetal={...surfaceMaterialPresets.metal,name:'Inox bassin',color:'#d1dde3',roughness:.24,metalness:.88};
  const skylightGlass={...surfaceMaterialPresets.glass,name:'Verrière',color:'#d6f0f7',opacity:.20,roughness:.08};

  const cellX=c=>-HALF+(c+.5)*CELL;
  const cellZ=r=>-HALF+(r+.5)*CELL;

  const block=(name,x,y0,y1,z,w,d,color='#eef3f2',extra={})=>{
    const h=y1-y0;
    pieces.push({
      name,x,y:y0+h/2,z,w,h,d,material:8,color,texture:ceramic,normalMap:ceramicNormal,normalStrength:.85,
      uvScale:UV_SCALE,worldUv:true,surfaceMaterial:glazed(color),...extra,
    });
  };
  const arch=(name,x,y0,y1,z,w,d,color='#e6efef',yaw=0)=>{
    const h=y1-y0;
    pieces.push({
      name,x,y:y0+h/2,z,w,h,d,yaw,material:8,primitive:'arch',color,texture:ceramic,normalMap:ceramicNormal,normalStrength:.85,
      uvScale:UV_SCALE,worldUv:true,surfaceMaterial:glazed(color,.26),
    });
  };
  const col=(name,x,y0,y1,z,r,color='#e8f0f0')=>{
    const h=y1-y0;
    pieces.push({
      name,x,y:y0+h/2,z,w:r,h,d:r,material:8,primitive:'cylinder',color,texture:ceramic,normalMap:ceramicNormal,normalStrength:.80,
      uvScale:UV_SCALE,worldUv:true,surfaceMaterial:glazed(color,.23),
    });
  };
  const solidStairs=(name,cx,cz,axis,dir,width,topY,floorY,steps,tread=.45,color='#d4e6e6')=>{
    // Use the new parametric solid stairs primitive (1 piece + smooth convex physics, anchored to floorY)
    const run=steps*tread, h=topY-floorY;
    const x=axis==='x'?cx+dir*run/2:cx, z=axis==='z'?cz+dir*run/2:cz;
    // stairsGeometry ascends from +Z (low) to -Z (high); rotate yaw so high end meets (cx, cz)
    const yaw=axis==='z'?(dir<0?180:0):(dir<0?-90:90);
    pieces.push({
      name,x,y:floorY+h/2,z,w:width,h,d:run,yaw,material:8,primitive:'stairs',color,
      texture:ceramic,normalMap:ceramicNormal,normalStrength:.85,uvScale:UV_SCALE,worldUv:true,
      surfaceMaterial:glazed(color,.25),
    });
  };
  const vault=(name,x,y0,y1,z,w,d,color='#dfecec',yaw=0)=>{
    const h=y1-y0;
    pieces.push({
      name,x,y:y0+h/2,z,w,h,d,yaw,material:8,primitive:'vault',color,texture:ceramic,normalMap:ceramicNormal,
      normalStrength:.80,uvScale:UV_SCALE,worldUv:true,surfaceMaterial:glazed(color,.26),
    });
  };
  const lamp=(name,x,y,z,w,h,d,color='#edf9ff',power=12,range=18)=>pieces.push({
    name,x,y,z,w,h,d,solid:false,color,material:8,lamp:{power,range,color},
  });
  const skylightFrame=(x,z,w,d,ceilTop=CEIL_TOP,shaftH=2.4)=>{
    const t=.45;
    block('Trémie nord',x,ceilTop,ceilTop+shaftH,z-d/2-t/2,w+t*2,t,'#e4efef');
    block('Trémie sud',x,ceilTop,ceilTop+shaftH,z+d/2+t/2,w+t*2,t,'#e4efef');
    block('Trémie ouest',x-w/2-t/2,ceilTop,ceilTop+shaftH,z,t,d,'#e4efef');
    block('Trémie est',x+w/2+t/2,ceilTop,ceilTop+shaftH,z,t,d,'#e4efef');
    pieces.push({name:'Verrière',x,y:ceilTop+shaftH-.08,z,w,h:.10,d,solid:false,
      material:10,color:'#d8f3fa',surfaceMaterial:skylightGlass});
  };
  const ladder=(name,x,topY,floorY,z,axis='x',facing=1)=>{
    const h=Math.max(1.8,(topY+.35)-(floorY+.25));
    const cy=floorY+.25+h/2;
    const ox=axis==='x'?facing*.09:0, oz=axis==='z'?facing*.09:0;
    for(const s of [-.26,.26]){
      pieces.push({name:name+' montant',x:x+ox+(axis==='z'?s:0),y:cy,z:z+oz+(axis==='x'?s:0),
        w:.05,h,d:.05,material:7,primitive:'cylinder',color:'#d6e3e8',surfaceMaterial:brushedMetal});
    }
    const rungs=Math.max(4,Math.floor((topY-floorY-.35)/.45));
    for(let r=0;r<rungs;r++){
      const ry=topY-.22-r*.45;
      if(ry<floorY+.30)break;
      pieces.push({name:name+' barreau',x:x+ox,y:ry,z:z+oz,
        w:axis==='z'?.54:.04,h:.04,d:axis==='x'?.54:.04,material:7,color:'#d6e3e8',surfaceMaterial:brushedMetal});
    }
  };

  // =========================================================================
  // 1. FLOORS & OUTER SHELL (144m x 144m = 20,736m2 + 36m x 36m = 1,296m2 => 22,032m2)
  // =========================================================================
  block('Fond mégastructure',0,MAIN_FLOOR-.45,MAIN_FLOOR,0,144.9,144.9,'#b7d5d6');
  block('Fond cathédrale profonde',0,DEEP_FLOOR-.45,DEEP_FLOOR,-90,36.9,36.9,'#8bb7c0');
  block('Paroi fosse',0,DEEP_FLOOR,MAIN_FLOOR,-72.225,36.0,.45,'#9bc5cc');

  // Outer perimeter walls (anchored solidly down to floor)
  block('Mur sud complexe',0,MAIN_FLOOR,CEIL_TOP,72.225,144.9,.45,'#e7f0ef');
  block('Mur ouest complexe',-72.225,MAIN_FLOOR,CEIL_TOP,0,.45,144.9,'#e5eeed');
  block('Mur est complexe',72.225,MAIN_FLOOR,CEIL_TOP,0,.45,144.9,'#e5eeed');
  block('Mur nord ouest',-45.0,MAIN_FLOOR,CEIL_TOP,-72.225,54.0,.45,'#e5eeed');
  block('Mur nord est',45.0,MAIN_FLOOR,CEIL_TOP,-72.225,54.0,.45,'#e5eeed');

  // Deep Cathedral Sanctuary outer walls (from DEEP_FLOOR to CATH_TOP = 11.25m)
  block('Mur cathédrale ouest',-18.225,DEEP_FLOOR,CATH_TOP,-90,.45,36.9,'#dfecec');
  block('Mur cathédrale est',18.225,DEEP_FLOOR,CATH_TOP,-90,.45,36.9,'#dfecec');
  block('Mur cathédrale nord',0,DEEP_FLOOR,CATH_TOP,-108.225,36.9,.45,'#dfecec');
  block('Tympan cathédrale',0,CEIL_TOP,CATH_TOP,-72.225,36.0,.45,'#dfecec');

  // =========================================================================
  // 2. 8x8 ARCHITECTURAL MACRO-GRID (64 SECTORS OF 18m x 18m, ZERO ARCH COLLISIONS)
  // Every wall/arch spans exactly one 18m grid edge -> perpendicular edges meet ONLY at grid corners!
  // =========================================================================
  // Define multi-cell open mega-halls where internal dividers are completely open:
  //   - Grand Entry Atrium:    cols 3..4, row 7        (36 x 18m)
  //   - Grande Salle Hypostyle: cols 3..4, rows 5..6   (36 x 36m)
  //   - Thermes Ouest Hall:    cols 0..1, rows 3..4    (36 x 36m)
  //   - Oasis Est Hall:        cols 6..7, rows 2..3    (36 x 36m)
  //   - Cloître Nord Hall:     cols 3..4, rows 0..1    (36 x 36m)
  const sameHall=(c1,r1,c2,r2)=>{
    const halls=[
      [3,4,5,7],[0,1,3,4],[6,7,2,3],[3,4,0,1],
    ];
    return halls.some(([x0,x1,z0,z1])=>c1>=x0&&c1<=x1&&r1>=z0&&r1<=z1&&c2>=x0&&c2<=x1&&r2>=z0&&r2<=z1);
  };

  // Seeded DFS spanning tree + 45% extra arched loops so ALL 64 sectors are richly connected without deadlocks
  const edgeKey=(a,b)=>a<b?a+'-'+b:b+'-'+a;
  const idx=(c,r)=>r*COLS+c;
  const visited=new Set([idx(3,7)]), openEdges=new Set();
  const stack=[[3,7]];
  while(stack.length){
    const [c,r]=stack.at(-1);
    const dirs=[[1,0],[-1,0],[0,1],[0,-1]].filter(([dc,dr])=>{
      const nc=c+dc,nr=r+dr;
      return nc>=0&&nc<COLS&&nr>=0&&nr<ROWS&&!visited.has(idx(nc,nr));
    });
    if(!dirs.length){stack.pop();continue;}
    const [dc,dr]=dirs[Math.floor(rng()*dirs.length)];
    const nc=c+dc,nr=r+dr;
    visited.add(idx(nc,nr));
    openEdges.add(edgeKey(idx(c,r),idx(nc,nr)));
    stack.push([nc,nr]);
  }
  // Guarantee central spine & key cross-corridors are open arches
  for(let r=0;r<ROWS-1;r++){
    openEdges.add(edgeKey(idx(3,r),idx(3,r+1)));
    openEdges.add(edgeKey(idx(4,r),idx(4,r+1)));
  }
  for(let c=0;c<COLS-1;c++){
    openEdges.add(edgeKey(idx(c,4),idx(c+1,4)));
    openEdges.add(edgeKey(idx(c,1),idx(c+1,1)));
  }

  // Emit grid dividers:
  //   - Same open mega-hall -> completely open (no divider)
  //   - Open edge or extra loop (~42% chance) -> 18m Archway (swim/walk under!)
  //   - Closed edge -> Solid 18m tiled wall (creates true liminal maze mystery, hides distant rooms!)
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      // East edge (between c and c+1) -> yaw = 90
      if(c<COLS-1&&!sameHall(c,r,c+1,r)){
        const x=-HALF+(c+1)*CELL, z=cellZ(r);
        const isOpen=openEdges.has(edgeKey(idx(c,r),idx(c+1,r)))||rng()<.40;
        if(isOpen)arch('Arche nord-sud',x,MAIN_FLOOR,CEIL_BOT,z,CELL,1.35,'#e5efef',90);
        else block('Mur secteur ns',x,MAIN_FLOOR,CEIL_BOT,z,1.35,CELL,'#e8f1f0');
      }
      // South edge (between r and r+1) -> yaw = 0
      if(r<ROWS-1&&!sameHall(c,r,c,r+1)){
        const x=cellX(c), z=-HALF+(r+1)*CELL;
        const isOpen=openEdges.has(edgeKey(idx(c,r),idx(c,r+1)))||rng()<.40;
        if(isOpen)arch('Arche est-ouest',x,MAIN_FLOOR,CEIL_BOT,z,CELL,1.35,'#e6efef',0);
        else block('Mur secteur eo',x,MAIN_FLOOR,CEIL_BOT,z,CELL,1.35,'#e8f1f0');
      }
    }
  }
  // Centered triple monumental threshold at z = 54.0 so Passerelle (x=0) glides straight through the central arch!
  arch('Arche atrium centre',0,MAIN_FLOOR,CEIL_BOT,54.0,14.4,1.35,'#e6efef',0);
  arch('Arche atrium ouest',-12.6,MAIN_FLOOR,CEIL_BOT,54.0,10.8,1.35,'#e6efef',0);
  arch('Arche atrium est',12.6,MAIN_FLOOR,CEIL_BOT,54.0,10.8,1.35,'#e6efef',0);
  // Twin monumental portals into the Deep Cathedral Sanctuary at z = -72.0 (cols 3 & 4)
  arch('Grande arche cathédrale ouest',cellX(3),MAIN_FLOOR,CEIL_BOT,-72.0,CELL,1.8,'#dfecec',0);
  arch('Grande arche cathédrale est',cellX(4),MAIN_FLOOR,CEIL_BOT,-72.0,CELL,1.8,'#dfecec',0);

  // =========================================================================
  // 3. DISTINCT ARCHITECTURAL ZONES & LANDMARKS (zero repetition fatigue!)
  // =========================================================================
  // A) Grand Entry Atrium (cols 3..4, row 7, z in [54, 72], x in [-18, 18])
  block('Quai du départ',0,MAIN_FLOOR,DECK_TOP,68.4,36.0,7.2,'#f1f5f4');
  solidStairs('Marche entrée ouest',-9.7875,64.8,'z',-1,16.425,DECK_TOP,MAIN_FLOOR,8,.45,'#d4e5e6');
  solidStairs('Marche entrée est',9.7875,64.8,'z',-1,16.425,DECK_TOP,MAIN_FLOOR,8,.45,'#d4e5e6');
  // Central Passerelle running 46.8m from Quai du départ through Atrium & Hypostyle Hall (solid to floor)
  block('Passerelle',0,MAIN_FLOOR,DECK_TOP,41.4,3.15,46.8,'#f3f7f6');

  // B) Grande Salle Hypostyle (cols 3..4, rows 5..6, x in [-18, 18], z in [18, 54]): 12 monumental columns
  for(const z of [24.3,36.0,47.7]){
    for(const x of [-12.6,-5.4,5.4,12.6]){
      col('Colonne hypostyle',x,MAIN_FLOOR,CEIL_BOT,z,1.26,'#eaf2f1');
    }
  }

  // C) Thermes Ouest Hall (cols 0..1, rows 3..4, x in [-72, -36], z in [-18, 18]): promenade + wading terraces + stairs
  block('Promenade thermes ouest',-70.2,MAIN_FLOOR,DECK_TOP,0,3.6,36.0,'#eef3f2');
  block('Plage thermale',-54.0,MAIN_FLOOR,-.55,0,14.4,21.6,'#cde1e2');
  solidStairs('Marche plage nord',-54.0,-10.8,'z',-1,14.4,-.55,MAIN_FLOOR,5,.45,'#c4dbdd');
  solidStairs('Marche plage sud',-54.0,10.8,'z',1,14.4,-.55,MAIN_FLOOR,5,.45,'#c4dbdd');
  for(const z of [-12.6,12.6]){
    col('Colonne thermes',-62.1,MAIN_FLOOR,CEIL_BOT,z,1.15,'#e6efef');
    col('Colonne thermes',-45.9,MAIN_FLOOR,CEIL_BOT,z,1.15,'#e6efef');
  }
  ladder('Échelle thermes',-68.4,DECK_TOP,MAIN_FLOOR,0,'x',1);

  // D) Oasis Est Hall (cols 6..7, rows 2..3, x in [36, 72], z in [-36, 0]): twin islands, bridges & columns
  block('Îlot oasis nord',54.0,MAIN_FLOOR,DECK_TOP,-27.0,9.0,9.0,'#f0f5f4');
  block('Îlot oasis sud',54.0,MAIN_FLOOR,DECK_TOP,-9.0,9.0,9.0,'#f0f5f4');
  block('Passerelle oasis',54.0,MAIN_FLOOR,DECK_TOP,-18.0,2.7,9.0,'#f3f7f6');
  ladder('Échelle oasis nord',49.5,DECK_TOP,MAIN_FLOOR,-27.0,'x',-1);
  ladder('Échelle oasis sud',58.5,DECK_TOP,MAIN_FLOOR,-9.0,'x',1);
  for(const x of [42.3,65.7])for(const z of [-27.0,-9.0])
    col('Colonne oasis',x,MAIN_FLOOR,CEIL_BOT,z,1.15,'#e8f0f0');

  // E) Cloître Nord Hall (cols 3..4, rows 0..1, x in [-18, 18], z in [-72, -36]): reflection colonnade
  block('Îlot cloître',0,MAIN_FLOOR,DECK_TOP,-54.0,7.2,7.2,'#eef4f3');
  ladder('Échelle cloître',-3.6,DECK_TOP,MAIN_FLOOR,-54.0,'x',-1);
  for(const x of [-11.7,11.7])for(const z of [-63.0,-54.0,-45.0])
    col('Colonne cloître',x,MAIN_FLOOR,CEIL_BOT,z,1.15,'#e6efef');

  // F) Varied sector landmarks across outer labyrinth rooms (islands, single columns, benches)
  const variedIslands=[[1,6],[6,6],[1,1],[6,0],[2,3],[5,4]];
  for(const [c,r] of variedIslands){
    const cx=cellX(c),cz=cellZ(r);
    block('Îlot secteur',cx,MAIN_FLOOR,DECK_TOP,cz,4.5,4.5,'#edf4f3');
    ladder('Échelle secteur',cx-2.25,DECK_TOP,MAIN_FLOOR,cz,'x',-1);
  }
  const pillarCells=[[0,7],[7,7],[0,2],[7,5],[2,5],[5,2],[2,0],[5,0],[0,0],[7,0]];
  for(const [c,r] of pillarCells){
    const cx=cellX(c),cz=cellZ(r);
    col('Colonne chambre',cx-3.6,MAIN_FLOOR,CEIL_BOT,cz-3.6,.95,'#e8f0f0');
    col('Colonne chambre',cx+3.6,MAIN_FLOOR,CEIL_BOT,cz+3.6,.95,'#e8f0f0');
  }

  // G) Deep Cathedral Sanctuary (36m x 36m, z in [-108, -72], DEEP_FLOOR = -4.50, CATH_BOT = 10.80)
  block('Quai nord cathédrale',0,DEEP_FLOOR,DECK_TOP,-105.75,36.0,4.5,'#ebf2f2');
  block('Îlot cathédrale ouest',-8.1,DEEP_FLOOR,DECK_TOP,-90.0,5.4,5.4,'#eef4f3');
  block('Îlot cathédrale est',8.1,DEEP_FLOOR,DECK_TOP,-90.0,5.4,5.4,'#eef4f3');
  ladder('Échelle cathédrale ouest',-5.4,DECK_TOP,DEEP_FLOOR,-90.0,'x',1);
  ladder('Échelle cathédrale est',5.4,DECK_TOP,DEEP_FLOOR,-90.0,'x',-1);
  // 2-tier solid masonry diving tower + full staircases resting 100% on Quai nord cathédrale
  block('Massif plongeoir bas',-6.3,DEEP_FLOOR,2.475,-102.6,4.5,4.5,'#edf4f3');
  block('Plongeoir bas',-6.3,2.15,2.475,-99.45,3.15,1.8,'#f3f8f7');
  solidStairs('Escalier plongeoir bas',-8.55,-105.75,'x',-1,4.5,2.475,DECK_TOP,9,.45,'#e2eded');
  block('Massif plongeoir haut',6.3,DEEP_FLOOR,4.725,-102.6,4.5,4.5,'#edf4f3');
  block('Plongeoir haut',6.3,4.40,4.725,-99.45,3.15,1.8,'#f3f8f7');
  solidStairs('Escalier plongeoir haut',8.55,-105.75,'x',1,4.5,4.725,DECK_TOP,15,.45,'#e2eded');
  for(const x of [-13.5,13.5])for(const z of [-80.1,-90.0,-99.9])
    col('Colonne cathédrale',x,DEEP_FLOOR,CATH_BOT,z,1.53,'#e3eeee');

  // =========================================================================
  // 4. WATERTIGHT CEILINGS WITH 7 FRAMED SKYLIGHT SHAFTS & RECESSED LIGHTS
  // =========================================================================
  // Build each of the 8 ceiling rows (18m deep) cleanly, punching exact framed skylights in designated rows!
  const rowSkylights=new Map([
    [7,[{x:0,w:14.4}]],           // Grand Entry Atrium skylight
    [6,[{x:0,w:14.4}]],           // Hypostyle South skylight
    [5,[{x:0,w:14.4}]],           // Hypostyle North skylight
    [4,[{x:-54.0,w:14.4}]],       // West Thermes skylight
    [3,[{x:54.0,w:14.4}]],        // East Oasis skylight
    [1,[{x:0,w:14.4}]],           // Cloître Nord skylight
  ]);
  for(let r=0;r<ROWS;r++){
    const z0=-HALF+r*CELL, zc=cellZ(r);
    const holes=rowSkylights.get(r);
    if(!holes){
      block('Plafond rangée '+r,0,CEIL_BOT,CEIL_TOP,zc,144.0,CELL,'#dfebec');
    }else{
      const holeD=9.0, sideD=(CELL-holeD)/2;
      block('Plafond bande nord '+r,0,CEIL_BOT,CEIL_TOP,z0+sideD/2,144.0,sideD,'#dfebec');
      block('Plafond bande sud '+r,0,CEIL_BOT,CEIL_TOP,z0+CELL-sideD/2,144.0,sideD,'#dfebec');
      let cursor=-HALF;
      for(const h of holes){
        const leftEdge=h.x-h.w/2, rightEdge=h.x+h.w/2;
        if(leftEdge>cursor)block('Plafond travée '+r,(cursor+leftEdge)/2,CEIL_BOT,CEIL_TOP,zc,leftEdge-cursor,holeD,'#dfebec');
        skylightFrame(h.x,zc,h.w,holeD,CEIL_TOP,2.4);
        cursor=rightEdge;
      }
      if(cursor<HALF)block('Plafond travée fin '+r,(cursor+HALF)/2,CEIL_BOT,CEIL_TOP,zc,HALF-cursor,holeD,'#dfebec');
    }
  }
  // Deep Cathedral ceiling (36m x 36m, CATH_BOT = 10.80) with giant 18m x 14.4m framed skylight
  block('Plafond cathédrale nord',0,CATH_BOT,CATH_TOP,-102.6,36.0,10.8,'#dae8e9');
  block('Plafond cathédrale sud',0,CATH_BOT,CATH_TOP,-77.4,36.0,10.8,'#dae8e9');
  block('Plafond cathédrale ouest',-13.5,CATH_BOT,CATH_TOP,-90.0,9.0,14.4,'#dae8e9');
  block('Plafond cathédrale est',13.5,CATH_BOT,CATH_TOP,-90.0,9.0,14.4,'#dae8e9');
  skylightFrame(0,-90.0,18.0,14.4,CATH_TOP,3.0);

  // Curved barrel-vault canopies framing the Hypostyle Nave & Cloître Nord approaches
  vault('Voûte nef sud',0,CEIL_BOT-1.8,CEIL_BOT,36.0,12.6,14.4,'#e3efef',0);
  vault('Voûte cloître nord',0,CEIL_BOT-1.8,CEIL_BOT,-54.0,12.6,14.4,'#e1eded',0);
  // Atmospheric ceiling lights (strategically distributed, never colliding with columns)
  for(let r=0;r<ROWS;r+=2)for(let c=0;c<COLS;c+=2){
    lamp('Dalle lumineuse',cellX(c),CEIL_BOT-.04,cellZ(r),1.5,.08,1.8,'#eef9ff',12,20);
  }
  // Flush underwater floor spots for deep glow
  for(const [x,z] of [[0,27],[-54,0],[54,-18],[0,-54],[-45,45],[45,45],[-45,-45],[45,-45]]){
    lamp('Spot immergé',x,MAIN_FLOOR-.01,z,1.0,.03,1.0,'#78e8ff',14,16);
  }
  for(const x of [-9.0,9.0])for(const z of [-84.0,-96.0])
    lamp('Spot cathédrale',x,DEEP_FLOOR-.01,z,1.2,.03,1.2,'#66e4ff',24,22);

  // =========================================================================
  // 5. TWO WATERTIGHT SEAMLESS WATER VOLUMES (20,736m2 + 1,296m2 = 22,032m2)
  // =========================================================================
  const unifiedWater={color:'#4eb6c0',deep:'#0b4557',filter:'#267f8c',clarity:22,waves:.20,waveHeight:.018,
    speed:.52,reflection:.84,roughness:.19,caustics:.68,density:1,propulsion:1.15,direction:0,ceiling:true,localReflection:true};
  pieces.push({name:'Eau de la mégastructure',x:0,y:(MAIN_FLOOR-.10)/2,z:0,w:144.0,h:MAIN_FLOOR*-1-.10,d:144.0,solid:false,
    water:{...unifiedWater}});
  pieces.push({name:'Eau de la cathédrale profonde',x:0,y:(DEEP_FLOOR-.10)/2,z:-90.0,w:36.0,h:DEEP_FLOOR*-1-.10,d:36.0,solid:false,
    water:{...unifiedWater}});

  return {format:'gorilla-lab-map',version:1,name:'Pool room — Bassin 04',worldSize:240,pieces,
    spawn:{x:0,y:DECK_TOP+.04,z:68.4,yaw:0},environment:{preset:0,sky:'color',skyColor:'#d9eef5',fog:true,
      fogColor:'#d7e8ec',fogNear:20,fogFar:95,sunPower:1.95,ambientPower:2.15,ambientColor:'#eef7f9',
      groundColor:'#7ea8b2',sunHalo:.30,bloomThreshold:1.65}};
}
