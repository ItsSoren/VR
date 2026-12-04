// Ce budget ne touche qu’au canvas PC/mobile. Les casques ont leur propre framebuffer XR.
export function screenPixelRatio(level,dpr,mobile,width=390,height=844){
  if(mobile){
    const shortEdge=Math.max(1,Math.min(width,height));
    const targetShortEdge=360+60*Math.min(level,3);
    const pixelBudget=Math.min(1_400_000,310_000+level*150_000);
    const budgetRatio=Math.sqrt(pixelBudget/Math.max(1,width*height));
    const preferred=Math.max(.90+level*.10,targetShortEdge/shortEdge);
    return Math.min(dpr,1.65,budgetRatio,preferred);
  }
  return Math.min(dpr,1.75)*(.53+level*.047);
}
