export function groundAt(terrain,x,z){
  if(!terrain)return -.27;
  const {count,start,step,cells}=terrain;
  const u=Math.max(0,Math.min(count-1.000001,(x-start)/step));
  const v=Math.max(0,Math.min(count-1.000001,(z-start)/step));
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=j*count+i;
  const heights=[cells[k][0],cells[k+1][0],cells[k+count][0],cells[k+count+1][0]];
  if(a+b<=1)return heights[0]+a*(heights[1]-heights[0])+b*(heights[2]-heights[0]);
  return heights[3]+(1-a)*(heights[2]-heights[3])+(1-b)*(heights[1]-heights[3]);
}

export function scenery(terrain,vector){
  if(!terrain)return [];
  const {count,start,step,cells}=terrain,data=[];
  const triple=(p,q,r,colors)=>{
    let n=vector.unit(vector.cross(vector.sub(q,p),vector.sub(r,p)));
    if(n[1]<0)n=vector.scale(n,-1);
    for(const [i,v] of [p,q,r].entries())data.push(...v,...n,...colors[i],0);
  };
  for(let row=0;row<count-1;row++)for(let col=0;col<count-1;col++){
    const k=row*count+col;
    const indices=[k,k+1,k+count,k+count+1];
    const points=indices.map((n,i)=>[start+(col+i%2)*step,cells[n][0],start+(row+(i>>1))*step]);
    const colors=indices.map(n=>cells[n].slice(1,4).map(v=>v/255));
    for(const ids of [[0,2,1],[1,2,3]])triple(...ids.map(i=>points[i]),ids.map(i=>colors[i]));
  }
  // Vegetation clusters are inferred from the imagery colour, not individual tree survey points.
  for(let row=2;row<count-2;row+=2)for(let col=2;col<count-2;col+=2){
    const cell=cells[row*count+col];
    if(!cell[4])continue;
    const seed=((row*24973+col*31397)%991)/991;
    if(seed<.32)continue;
    const x=start+col*step+seed*6,z=start+row*step-seed*5;
    if(x>-14&&x<44&&z>-22&&z<48)continue;
    const y=groundAt(terrain,x,z),height=10+seed*19;
    const crown=[(.19+seed*.08),(.28+seed*.12),(.12+seed*.07)];
    for(const [tier,width] of [[.27,.23],[.49,.20],[.65,.14]]){
      for(let i=0;i<7;i++){
        const a=i*Math.PI*2/7,b=(i+1)*Math.PI*2/7;
        const radius=height*width;
        triple([x+Math.cos(a)*radius,y+height*tier,z+Math.sin(a)*radius],
          [x+Math.cos(b)*radius,y+height*tier,z+Math.sin(b)*radius],
          [x,y+height*(tier+.39),z],[crown,crown,crown.map(v=>v*1.17)]);
      }
    }
  }
  return data;
}
