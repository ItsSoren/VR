import {BoxGeometry,Vector3} from 'three';

const epsilon=1e-6;
const axisValues=['x','y','z'];
const unique=values=>values.sort((a,b)=>a-b).filter((value,i)=>i===0||value-values[i-1]>epsilon);

function gridEdges(min,max,features,aligned){
  const precise=unique([min,max,...features]);
  if(aligned&&precise.length<=32)return precise;
  const count=Math.max(4,Math.min(24,Math.ceil((max-min)/.12)));
  return Array.from({length:count+1},(_,i)=>min+(max-min)*i/count);
}

export function solidCollisionGeometries(geometry){
  const {position}=geometry.attributes;
  if(!position?.count)return [];
  geometry.computeBoundingBox();
  const bounds=geometry.boundingBox,size=bounds.getSize(new Vector3());
  if(Math.min(size.x,size.y,size.z)<epsilon)return [];
  // Cast from the narrowest side to keep a doorway's opening and depth distinct.
  const [depth,u,v]=axisValues.slice().sort((a,b)=>size[a]-size[b]);
  const coordinates=vertex=>[position.getComponent(vertex,uIndex),position.getComponent(vertex,vIndex),position.getComponent(vertex,depthIndex)];
  const uIndex=axisValues.indexOf(u),vIndex=axisValues.indexOf(v),depthIndex=axisValues.indexOf(depth);
  const uFeatures=[],vFeatures=[],triangles=[];
  const length=geometry.index?.count??position.count;
  let aligned=true;
  for(let i=0;i<length;i+=3){
    const [a,b,c]=[0,1,2].map(n=>coordinates(geometry.index?.getX(i+n)??i+n));
    const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1];
    const dz=b[2]-a[2],ez=c[2]-a[2],det=dx*ey-dy*ex;
    const normal=[dy*ez-dz*ey,dz*ex-dx*ez,det];
    if(normal.filter(value=>Math.abs(value)>epsilon).length>1)aligned=false;
    for(const vertex of [a,b,c]){uFeatures.push(vertex[0]);vFeatures.push(vertex[1]);}
    if(Math.abs(det)<epsilon*epsilon)continue;
    triangles.push({a,dx,dy,ex,ey,dz,ez,divisor:1/det,
      lowU:Math.min(a[0],b[0],c[0]),highU:Math.max(a[0],b[0],c[0]),
      lowV:Math.min(a[1],b[1],c[1]),highV:Math.max(a[1],b[1],c[1])});
  }
  const xs=gridEdges(bounds.min[u],bounds.max[u],uFeatures,aligned);
  const ys=gridEdges(bounds.min[v],bounds.max[v],vFeatures,aligned);
  const columns=[];
  const depthStep=size[depth]/32;
  for(let row=0;row<ys.length-1;row++){
    const y=(ys[row]+ys[row+1])/2,rowTriangles=triangles.filter(t=>y>=t.lowV-epsilon&&y<=t.highV+epsilon);
    columns[row]=[];
    for(let col=0;col<xs.length-1;col++){
      const x=(xs[col]+xs[col+1])/2,depths=[];
      for(const t of rowTriangles){
        if(x<t.lowU-epsilon||x>t.highU+epsilon)continue;
        const u=x-t.a[0],v=y-t.a[1];
        const a=(u*t.ey-v*t.ex)*t.divisor,b=(v*t.dx-u*t.dy)*t.divisor;
        if(a>=-epsilon&&b>=-epsilon&&a+b<=1+epsilon)depths.push(t.a[2]+a*t.dz+b*t.ez);
      }
      const crossings=unique(depths);
      const intervals=[];
      for(let i=0;i+1<crossings.length;i+=2){
        const snap=value=>aligned?value:bounds.min[depth]+Math.round((value-bounds.min[depth])/depthStep)*depthStep;
        const from=snap(crossings[i]),to=snap(crossings[i+1]);
        if(to-from>epsilon)intervals.push([from,to]);
      }
      if(intervals.length)columns[row][col]={intervals,key:intervals.flat().map(n=>n.toFixed(5)).join('|')};
    }
  }
  const hulls=[];
  for(let y=0;y<ys.length-1;y++)for(let x=0;x<xs.length-1;x++){
    const cell=columns[y][x];
    if(!cell)continue;
    let right=x+1,bottom=y+1;
    while(columns[y][right]?.key===cell.key)right++;
    const sameRow=row=>{
      for(let i=x;i<right;i++)if(columns[row]?.[i]?.key!==cell.key)return false;
      return true;
    };
    while(sameRow(bottom))bottom++;
    for(let row=y;row<bottom;row++)for(let col=x;col<right;col++)columns[row][col]=null;
    for(const [from,to] of cell.intervals){
      const size=new Vector3(),center=new Vector3();
      size[u]=xs[right]-xs[x];size[v]=ys[bottom]-ys[y];size[depth]=to-from;
      center[u]=(xs[right]+xs[x])/2;center[v]=(ys[bottom]+ys[y])/2;center[depth]=(from+to)/2;
      hulls.push(new BoxGeometry(size.x,size.y,size.z).translate(center.x,center.y,center.z));
    }
  }
  return hulls;
}
