import {Box3,Ray,Vector3} from 'three';

export function sculptThicknessGuard(index,positions){
  const centers=new Float32Array(index.length);
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  const firstEdge=new Vector3(),secondEdge=new Vector3(),normal=new Vector3();
  const start=new Vector3(),end=new Vector3(),limited=new Vector3();
  const ray=new Ray(),sweep=new Box3();
  for(let offset=0;offset<index.length;offset+=3){
    for(let axis=0;axis<3;axis++)centers[offset+axis]=
      (positions[index[offset]*3+axis]+positions[index[offset+1]*3+axis]+positions[index[offset+2]*3+axis])/3;
  }
  function build(faces){
    const box=new Box3();
    if(faces.length<=12)return {box,faces};
    for(const offset of faces)box.expandByPoint(a.fromArray(centers,offset));
    const size=box.getSize(b);
    const axis=size.x>=size.y&&size.x>=size.z?0:size.y>=size.z?1:2;
    faces.sort((left,right)=>centers[left+axis]-centers[right+axis]);
    const split=faces.length>>1;
    return {box,left:build(faces.slice(0,split)),right:build(faces.slice(split))};
  }
  const root=build(Array.from({length:index.length/3},(_,i)=>i*3));
  function refit(node,original){
    const {box,faces,left,right}=node;
    box.makeEmpty();
    if(faces){
      for(const face of faces)for(let k=0;k<3;k++)box.expandByPoint(a.fromArray(original,index[face+k]*3));
    }else{
      refit(left,original);refit(right,original);
      box.union(left.box).union(right.box);
    }
  }
  function clearance(node,original,id,nearest,thickness){
    if(!node.box.intersectsBox(sweep)||!ray.intersectsBox(node.box))return nearest;
    if(!node.faces){
      nearest=clearance(node.left,original,id,nearest,thickness);
      return clearance(node.right,original,id,nearest,thickness);
    }
    for(const face of node.faces){
      const ia=index[face],ib=index[face+1],ic=index[face+2];
      if(ia===id||ib===id||ic===id)continue;
      a.fromArray(original,ia*3);b.fromArray(original,ib*3);c.fromArray(original,ic*3);
      normal.crossVectors(firstEdge.subVectors(b,a),secondEdge.subVectors(c,a));
      const facing=normal.dot(ray.direction);
      if(facing<=1e-10)continue;
      const hit=ray.intersectTriangle(a,b,c,false,limited);
      if(hit)nearest=Math.min(nearest,hit.distanceTo(ray.origin)-thickness/Math.max(.2,facing/normal.length()));
    }
    return nearest;
  }
  function occluded(node,original,distance){
    if(!node.box.intersectsBox(sweep)||!ray.intersectsBox(node.box))return false;
    if(!node.faces)return occluded(node.left,original,distance)||occluded(node.right,original,distance);
    for(const face of node.faces){
      a.fromArray(original,index[face]*3);b.fromArray(original,index[face+1]*3);c.fromArray(original,index[face+2]*3);
      if(ray.intersectTriangle(a,b,c,false,limited)&&limited.distanceTo(ray.origin)<distance)return true;
    }
    return false;
  }
  return (original,position,weights,thickness,view)=>{
    refit(root,original);
    let stopped=0;
    for(const [i,[id]] of weights.entries()){
      const at=id*3;
      start.fromArray(original,at);end.fromArray(position,at);
      let distance=start.distanceTo(end);
      if(distance<1e-7)continue;
      if(view){
        ray.origin.copy(i<view.splitAt?view.origin:view.mirrored);
        ray.direction.subVectors(start,ray.origin).normalize();
        const depth=start.distanceTo(ray.origin);
        distance=end.sub(start).dot(ray.direction);
        sweep.makeEmpty().expandByPoint(ray.origin).expandByPoint(start).expandByScalar(1e-6);
        if(distance<1e-7||occluded(root,original,depth-.00025)){
          start.toArray(position,at);continue;
        }
      }else ray.direction.subVectors(end,start).divideScalar(distance);
      ray.origin.copy(start);
      const travel=distance+thickness*5;
      sweep.makeEmpty().expandByPoint(start).expandByPoint(ray.at(travel,limited)).expandByScalar(1e-6);
      const allowed=Math.max(0,clearance(root,original,id,distance,thickness));
      if(view||allowed<distance-1e-7)ray.at(allowed,limited).toArray(position,at);
      if(allowed<distance-1e-7)stopped++;
    }
    return stopped;
  };
}
