const radians=Math.PI/180;
export const vector={
  add:(a,b)=>a.map((v,i)=>v+b[i]),
  sub:(a,b)=>a.map((v,i)=>v-b[i]),
  scale:(a,n)=>a.map(v=>v*n),
  dot:(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),
  cross:([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d],
  unit:a=>a.map(v=>v/(Math.hypot(...a)||1))
};

export function sunAt(date,hour,latitude,longitude){
  // Solar coordinates from Julian date, with IST converted to UTC.
  const jd=(Date.parse(date+'T00:00:00Z')+(hour-5.5)*3600000)/86400000+2440587.5;
  const elapsed=jd-2451545;
  const mean=(357.529+0.98560028*elapsed)*radians;
  const lambda=(280.459+0.98564736*elapsed+1.915*Math.sin(mean)+.020*Math.sin(2*mean))*radians;
  const tilt=(23.439-.00000036*elapsed)*radians;
  const ascension=Math.atan2(Math.cos(tilt)*Math.sin(lambda),Math.cos(lambda));
  const declination=Math.asin(Math.sin(tilt)*Math.sin(lambda));
  const angle=(280.46061837+360.98564736629*elapsed+longitude)*radians-ascension;
  const lat=latitude*radians;
  const east=-Math.cos(declination)*Math.sin(angle);
  const north=Math.cos(lat)*Math.sin(declination)-Math.sin(lat)*Math.cos(declination)*Math.cos(angle);
  const up=Math.sin(lat)*Math.sin(declination)+Math.cos(lat)*Math.cos(declination)*Math.cos(angle);
  return {direction:[east,up,-north],altitude:Math.asin(up)/radians,azimuth:(Math.atan2(east,north)/radians+360)%360};
}

function view(eye,direction){
  const back=vector.scale(vector.unit(direction),-1);
  const right=vector.unit(vector.cross([0,1,0],back));
  const up=vector.cross(back,right);
  return [right[0],up[0],back[0],0,right[1],up[1],back[1],0,right[2],up[2],back[2],0,
    -vector.dot(right,eye),-vector.dot(up,eye),-vector.dot(back,eye),1];
}
function multiply(a,b){
  return b.map((_,i)=>{const col=(i>>2)*4,row=i%4;return a[row]*b[col]+a[row+4]*b[col+1]+a[row+8]*b[col+2]+a[row+12]*b[col+3]});
}
const faceIndices=[
  [[0,0,-1],[0,1,3,2]],[[0,0,1],[4,6,7,5]],
  [[-1,0,0],[0,2,6,4]],[[1,0,0],[1,5,7,3]],
  [[0,-1,0],[0,4,5,1]],[[0,1,0],[2,3,7,6]]
];
function rotate(v,b,sign=1){
  const [x,y,z]=v,a=sign*(b.roll||b.turn||b.tilt||0),c=Math.cos(a),s=Math.sin(a);
  return b.tilt?[x,y*c-z*s,y*s+z*c]:b.turn?[x*c+z*s,y,z*c-x*s]:[x*c-y*s,y*c+x*s,z];
}
export function rayBox(origin,direction,box){
  if(box.roll||box.turn||box.tilt){
    const mid=vector.scale(vector.add(box.min,box.max),.5);
    origin=vector.add(mid,rotate(vector.sub(origin,mid),box,-1));
    direction=rotate(direction,box,-1);
  }
  let lo=0,hi=Infinity;
  for(let i=0;i<3;i++){
    if(Math.abs(direction[i])<1e-8){
      if(origin[i]<box.min[i]||origin[i]>box.max[i])return Infinity;
      continue;
    }
    const a=(box.min[i]-origin[i])/direction[i],b=(box.max[i]-origin[i])/direction[i];
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi)return Infinity;
  }
  return lo;
}

export function renderer(canvas,landscape=[]){
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:false});
  if(!gl)throw new Error('This walkthrough needs WebGL 2. Open it in a browser with hardware acceleration.');
  function program(vertex,fragment){
    const p=gl.createProgram();
    for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,'#version 300 es\n'+source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(p,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  const lit=program(`
    layout(location=0)in vec3 pos; layout(location=1)in vec3 normal; layout(location=2)in vec3 color; layout(location=3)in float emit;
    uniform mat4 camera, light; out vec3 n,c,p; out vec4 shadow; out float glow;
    void main(){n=normal;c=color;p=pos;glow=emit;shadow=light*vec4(pos,1.);gl_Position=camera*vec4(pos,1.);}
  `,`
    precision highp float; in vec3 n,c,p; in vec4 shadow; in float glow; out vec4 frag;
    uniform vec3 sun,eye; uniform float sconces; uniform sampler2D depth;
    float hash(vec2 v){
      vec3 q=fract(v.xyx*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 v){
      vec2 i=floor(v),f=fract(v);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float joint(vec2 q,float t){
      vec2 w=max(fwidth(q),vec2(.0001));
      vec2 a=smoothstep(vec2(t)-w*.5,vec2(t)+w*.5,.5-abs(fract(q)-.5));
      return mix(a.x*a.y,1.,smoothstep(.3,1.,max(w.x,w.y)));
    }
    uniform vec3 lamps[16], roomMin[16], roomMax[16]; uniform int lampCount;
    void main(){
      vec3 s=shadow.xyz*.5+.5;
      float lambert=max(0.,dot(n,sun));
      float shade=0.;
      if(sun.y>0. && s.z>0. && s.z<1. && all(greaterThan(s.xy,vec2(0.))) && all(lessThan(s.xy,vec2(1.))) && lambert>0.){
        float bias=max(.00065,.0019*(1.-lambert));
        for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
          shade+=float(s.z-bias<=texture(depth,s.xy+vec2(i,j)/1536.).r)/9.;
        }
      }
      float daylight=smoothstep(-.12,.22,sun.y);
      vec3 light=vec3(.405,.436,.48)*(.21+.79*daylight)+vec3(1.05,.84,.6)*lambert*shade;
      if(s.z>=1. || any(lessThan(s.xy,vec2(0.))) || any(greaterThan(s.xy,vec2(1.)))) light+=vec3(.6,.53,.39)*lambert*daylight;
      for(int i=0;i<16;i++){
        if(i>=lampCount)break;
        if(any(lessThan(p,roomMin[i]))||any(greaterThan(p,roomMax[i])))continue;
        vec3 delta=lamps[i]-p;
        float fade=13./(7.+dot(delta,delta));
        light+=vec3(1.12,.83,.50)*fade*(.23+.77*max(0.,dot(n,normalize(delta))));
      }
      vec3 V=normalize(eye-p);
      vec2 uv=abs(n.y)>.7?p.xz:(abs(n.x)>.7?p.zy:p.xy);
      float dist=distance(p,eye);
      float mat=floor(glow+.01);
      vec3 base=c;
      float gloss=.018;
      float fine=noise(uv*36.);
      if(mat==2.||mat==3.){
        bool stone=mat==2.;
        vec2 q=uv*(stone?vec2(.71,3.9):vec2(1.1,2.25));
        q.x+=hash(vec2(floor(q.y),.31))*8.;
        float piece=hash(floor(q));
        base*= (.75+.51*piece)*(.60+.40*joint(q,.031))*(.79+.22*noise(uv*vec2(6,24))+.18*fine);
        base+=vec3(.055,.052,.044)*smoothstep(.84,1.,fract(q.y))*joint(q,.02);
        gloss=.12;
      }else if(mat==1.){
        vec2 q=uv*vec2(.13,1.61);
        q.x+=hash(vec2(0.,floor(q.y)));
        float g=uv.y*27.+1.8*noise(uv*vec2(.72,3.3));
        base*=(.84+.25*hash(floor(q)))*(.63+.37*joint(q,.009))*(.84+.17*noise(vec2(uv.x,g))+.13*fine);
        gloss=.1;
      }else if(mat==4.){
        base*= (.88+.15*hash(floor(uv*.55)))*(.72+.28*joint(uv*.55,.008))*(.96+.08*noise(uv*8.));
        gloss=.14;
      }else if(mat==0.){
        base*=.91+.12*noise(uv*1.7)+.06*fine;
        if(c.g>c.r*1.03)base*=.69+.53*noise(p.xz*.36)+.25*noise(uv*11.);
      }else if(mat==7.){
        vec2 st=p.xy+p.zy*vec2(.76,.23);
        float foliage=.52*noise(st*2.1)+.31*noise(st*5.7)+.17*noise(st*14.);
        if(foliage<.37)discard;
        base*=.37+1.43*foliage;
        light=mix(light,vec3(.57,.65,.63)*(.37+.63*daylight),.42);
      }else if(mat==6.)base*=.91+.16*fine;
      if(mat==5.){
        vec3 R=reflect(-V,n);
        float ridge=.06+.17*noise(R.xz*6.)+.04*noise(R.xz*21.);
        vec3 env=mix(vec3(.13,.24,.16)+.16*noise(R.xy*40.),vec3(.77,.88,.99),smoothstep(ridge-.02,ridge+.02,R.y));
        frag=vec4(env*(.33+.67*daylight)+vec3(1.,.74,.44)*pow(max(dot(R,sun),0.),65.),.16+.55*pow(1.-abs(dot(n,V)),3.));return;
      }
      float ao=1.;
      if(abs(n.y)<.6&&p.y>=-10.01&&p.y<20.)ao=.70+.30*smoothstep(0.,1.5,mod(p.y+.015,10.));
      float spec=pow(max(dot(n,normalize(sun+V)),0.),32.)*shade;
      vec3 rgb=base*sqrt(max(light,.0))*ao+vec3(1.,.86,.69)*gloss*spec+max(glow-mat,0.)*vec3(1.6,1.08,.52);
      for(int k=0;k<4;k++){
        float x=k==0?.36:k==1?10.64:k==2?15.36:29.95;
        vec3 d=p-vec3(x,5.94+10.*step(10.,p.y),34.8);
        rgb+=vec3(.95,.54,.18)*exp(-2.4*length(d.xz)-.72*abs(d.y))*sconces;
      }
      float mist=1.-exp(-max(0.,dist-55.)*.0037);
      frag=vec4(mix(rgb,vec3(.68,.77,.83)*(.18+.82*daylight),mist),1.);
    }
  `);
  const sky=program(`
    out vec2 clip;
    void main(){clip=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2))*2.-1.;gl_Position=vec4(clip,0.,1.);}
  `,`
    precision highp float;
    in vec2 clip; out vec4 frag;
    uniform vec3 forward, right, up, sun; uniform float aspect;
    void main(){
      vec3 dir=normalize(forward+0.753554*(clip.x*aspect*right+clip.y*up));
      float day=smoothstep(-.14,.16,sun.y);
      float horizon=pow(clamp(1.-abs(dir.y),0.,1.),4.);
      vec3 color=mix(vec3(.037,.062,.10),mix(vec3(.28,.56,.77),vec3(.73,.81,.77),horizon),day);
      float angle=acos(clamp(dot(dir,sun),-1.,1.));
      float disc=(1.-smoothstep(.008,.013,angle))*smoothstep(-.005,.018,sun.y);
      float halo=exp(-angle*12.)*smoothstep(-.08,.08,sun.y);
      color=mix(color,vec3(1.,.74,.39),halo*.7);
      frag=vec4(mix(color,vec3(1.,.94,.68),disc),1.);
    }
  `);
  const depthProgram=program('layout(location=0)in vec3 pos; uniform mat4 light; void main(){gl_Position=light*vec4(pos,1.);}',
    'precision highp float; void main(){}');
  const depth=gl.createTexture(), framebuffer=gl.createFramebuffer(), size=1536;
  gl.bindTexture(gl.TEXTURE_2D,depth);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,size,size,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  for(const [key,value] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,value);
  gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Shadow framebuffer unavailable.');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  const skyVao=gl.createVertexArray(),meshVao=gl.createVertexArray();
  gl.bindVertexArray(meshVao);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i===3?1:3,gl.FLOAT,false,40,i*12);}
  gl.enable(gl.DEPTH_TEST);
  const uniforms=Object.fromEntries(['sconces','eye','camera','light','sun','depth','lamps[0]','roomMin[0]','roomMax[0]','lampCount'].map(n=>[n,gl.getUniformLocation(lit,n)]));
  const skyUniform=Object.fromEntries(['forward','right','up','sun','aspect'].map(n=>[n,gl.getUniformLocation(sky,n)]));
  const depthLight=gl.getUniformLocation(depthProgram,'light');
  let sconces=0,opaque=0,count=0,shadowDirty=true,camera,circuits=[];
  return {
    geometry(boxes,activeCircuits=[]){
      sconces=boxes.some(b=>b.glow)?1:0;
      circuits=activeCircuits.slice(0,16);
      const data=[];
      for(const box of [...boxes].sort((a,b)=>Number(a.finish==='glass')-Number(b.finish==='glass'))){
        const mat=({wood:1,oak:1,stone:2,shingle:3,tile:4,glass:5,linen:6,upholstery:6})[box.finish]||0;
        const center=vector.scale(vector.add(box.min,box.max),.5);
        const half=vector.scale(vector.sub(box.max,box.min),.5);
        const bevel=/cushion|mattress|pillow|sofa|quilt|seat|bowl|basin|shade/i.test(box.name)?Math.min(...half,.18)*.78:0;
        const vertex=(local,normal)=>data.push(...vector.add(center,rotate(local,box)),...rotate(normal,box),...color,mat+(box.glow?.75:0));
        const color=[1,3,5].map(i=>parseInt(box.color.slice(i,i+2),16)/255);
        for(const [normal,ids] of faceIndices){
          const point=i=>half.map((h,j)=>((i>>j)&1?h:-h));
          if(!bevel){for(const i of [0,1,2,0,2,3])vertex(point(ids[i]),normal);continue;}
          const axes=[0,1,2].filter(j=>!normal[j]);
          const edge=half.map(h=>[-h,-h+bevel,h-bevel,h]);
          for(let u=0;u<3;u++)for(let v=0;v<3;v++)for(const i of [0,1,3,0,3,2]){
            const p=normal.map((n,j)=>n*half[j]);
            p[axes[0]]=edge[axes[0]][u+i%2];p[axes[1]]=edge[axes[1]][v+(i>>1)];
            const core=p.map((x,j)=>Math.sign(x)*Math.min(Math.abs(x),half[j]-bevel));
            const N=vector.unit(vector.sub(p,core));
            vertex(vector.add(core,vector.scale(N,bevel)),N);
          }
        }
        if(mat!==5)opaque=(landscape.length+data.length)/10;
      }
      const vertices=new Float32Array(landscape.length+data.length);
      vertices.set(landscape);
      vertices.set(data,landscape.length);
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
      count=vertices.length/10;shadowDirty=true;
    },
    lightChanged(){shadowDirty=true;},
    draw(eye,direction,solar){
      const dpr=Math.min(window.devicePixelRatio||1,1.7);
      const w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      const f=1/Math.tan(37*radians),near=.055,far=1150;
      camera=multiply([f*h/w,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0],view(eye,direction));
      const center=[15,7,16],sun=solar.direction;
      const light=multiply([1/43,0,0,0,0,1/43,0,0,0,0,-1/110,0,0,0,-1,1],
        view(vector.add(center,vector.scale(sun,110)),vector.scale(sun,-1)));
      if(shadowDirty&&sun[1]>0){
        gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.viewport(0,0,size,size);
        gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(depthProgram);
        gl.uniformMatrix4fv(depthLight,false,light);gl.drawArrays(gl.TRIANGLES,0,opaque);
      }
      shadowDirty=false;
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);gl.useProgram(sky);gl.bindVertexArray(skyVao);
      const right=vector.unit(vector.cross(direction,[0,1,0]));
      gl.uniform3fv(skyUniform.forward,direction);gl.uniform3fv(skyUniform.right,right);
      gl.uniform3fv(skyUniform.up,vector.cross(right,direction));gl.uniform3fv(skyUniform.sun,sun);
      gl.uniform1f(skyUniform.aspect,w/h);gl.drawArrays(gl.TRIANGLES,0,3);
      gl.enable(gl.DEPTH_TEST);gl.useProgram(lit);gl.bindVertexArray(meshVao);
      gl.uniform1i(uniforms.lampCount,circuits.length);
      if(circuits.length){
        gl.uniform3fv(uniforms['lamps[0]'],circuits.flatMap(c=>c.position));
        gl.uniform3fv(uniforms['roomMin[0]'],circuits.flatMap(c=>c.min));
        gl.uniform3fv(uniforms['roomMax[0]'],circuits.flatMap(c=>c.max));
      }
      gl.uniformMatrix4fv(uniforms.camera,false,camera);gl.uniformMatrix4fv(uniforms.light,false,light);
      gl.uniform1f(uniforms.sconces,sconces);gl.uniform3fv(uniforms.eye,eye);gl.uniform3fv(uniforms.sun,sun);gl.uniform1i(uniforms.depth,0);
      gl.bindTexture(gl.TEXTURE_2D,depth);gl.drawArrays(gl.TRIANGLES,0,opaque);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);gl.enable(gl.CULL_FACE);gl.cullFace(gl.FRONT);
      gl.drawArrays(gl.TRIANGLES,opaque,count-opaque);
      gl.disable(gl.CULL_FACE);gl.depthMask(true);gl.disable(gl.BLEND);
    },
    project(point){
      if(!camera)return null;
      const p=point.concat(1);
      const q=[0,1,2,3].map(row=>p.reduce((sum,v,i)=>sum+camera[row+i*4]*v,0));
      if(q[3]<=0||Math.abs(q[0])>q[3]||Math.abs(q[1])>q[3])return null;
      return [(q[0]/q[3]+1)*canvas.clientWidth/2,(1-q[1]/q[3])*canvas.clientHeight/2];
    }
  };
}
