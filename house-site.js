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
  const triple=(p,q,r,colors,material=0)=>{
    let n=vector.unit(vector.cross(vector.sub(q,p),vector.sub(r,p)));
    if(n[1]<0)n=vector.scale(n,-1);
    for(const [i,v] of [p,q,r].entries())data.push(...v,...n,...colors[i],material);
  };
  for(let row=0;row<count-1;row++)for(let col=0;col<count-1;col++){
    const k=row*count+col;
    const indices=[k,k+1,k+count,k+count+1];
    const points=indices.map((n,i)=>[start+(col+i%2)*step,cells[n][0],start+(row+(i>>1))*step]);
    const colors=indices.map(n=>cells[n].slice(1,4).map(v=>v/255));
    for(const ids of [[0,2,1],[1,2,3]])triple(...ids.map(i=>points[i]),ids.map(i=>colors[i]));
  }
  // Irregular branching silhouettes, with denser foliage on the near slopes.
  let state=4771;
  const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
  function tree(x,y,z,h,near){
    const tint=rand(),leaf=[.12+tint*.13,.22+tint*.12,.105+tint*.068],bark=[.22,.16,.11];
    for(let i=0;i<4;i++){
      const a=i*Math.PI*.5,b=a+Math.PI*.5;
      triple([x+Math.cos(a)*h*.019,y-.6,z+Math.sin(a)*h*.019],[x+Math.cos(b)*h*.019,y-.6,z+Math.sin(b)*h*.019],[x,y+h,z],[bark,bark,bark]);
    }
    const layers=near?10:4;
    for(let k=0;k<layers;k++){
      let t=k/layers;
      const a=k*2.4,r=h*(1-t)*.105,cx=x+Math.cos(a)*r,cz=z+Math.sin(a)*r;
      const w=h*(.18-.094*t),cy=y+h*(.33+.52*t);
      const n=near?13:7;
      const ring=Array.from({length:n},(_,j)=>{
        const b=j*Math.PI*2/n,l=w*(.62+.65*rand());
        return [cx+l*Math.cos(b),cy+w*(rand()-.42),cz+l*Math.sin(b)];
      });
      for(let j=0;j<n;j++){
        const v=ring[j],u=ring[(j+1)%n],m=.65+.47*rand()+.2*t;
        const colors=[m,m*.81,m*1.26].map(s=>leaf.map(c=>c*s));
        triple(v,u,[cx,cy+w*1.38,cz],colors,7);
        if(near)triple(v,u,[cx,cy-w*.64,cz],colors.map(col=>col.map(c=>c*.65)),7);
      }
    }
  }
  for(let row=1;row<count-1;row++)for(let col=1;col<count-1;col++){
    const cell=cells[row*count+col];
    const x=start+col*step+rand()*7,z=start+row*step+rand()*7;
    const near=Math.hypot(x-15,z-28)<90;
    if(x>-12&&x<43&&z>-24&&z<130)continue;
    if(Math.abs(z+11)<6||rand()>(cell[4]?.63:near?.52:.065))continue;
    tree(x,groundAt(terrain,x,z)-1,z,9+rand()*(near?21:28),near);
  }
  // Atmosphere and distant, wooded ridge silhouettes beyond the DEM.
  for(let k=0;k<3;k++){
    const radius=475+k*140,points=[];
    for(let j=0;j<501;j++){
      const a=j*Math.PI/250,x=radius*Math.cos(a),z=radius*Math.sin(a);
      points.push([[x,-260,z],[x,25+k*65+43*Math.sin(4*a+k)+26*Math.sin(9*a-k)+12*rand(),z]]);
    }
    const low=[.18,.28,.27],high=[.28,.38,.34];
    for(let j=0;j<500;j++){
      const [a,b]=points[j],[c,d]=points[j+1];
      triple(a,b,c,[low,high,low]);triple(b,c,d,[high,low,high]);
    }
  }
  return data;
}
