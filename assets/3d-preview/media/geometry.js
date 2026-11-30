// Deterministic, illustrative meshes. Coordinates are abstract and do not represent a patient.
const TAU = 2 * Math.PI;
const sin = Math.sin, cos = Math.cos;
function randomGenerator(seed) {
  return () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
}
function unit(v) {
  const d = Math.hypot(...v) || 1;
  return v.map(x => x / d);
}
function cross(a, b) {
  return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
}
class Mesh {
  constructor(withExpansion = false) {
    this.vertices = [];
    this.indices = [];
    this.expansion = withExpansion ? [] : null;
  }
  buffers() {
    // Each surface's adjacent triangles share their positions and normals.
    if (this.vertices.length / 8 > 65536) throw new Error("Mesh exceeds 16-bit index capacity");
    return {
      vertices: new Float32Array(this.vertices),
      indices: new Uint16Array(this.indices),
      expansion: this.expansion && new Float32Array(this.expansion)
    };
  }
  surface(rows, cols, sample, shade, group, offsetAt) {
    const start = this.vertices.length / 8;
    const width = cols + 1;
    for (let j=0;j<=rows;j++) {
      for (let i=0;i<=cols;i++) {
        const u=i/cols, v=j/rows;
        const point=sample(u,v);
        const du=sample(u+.0002,v), dv=sample(u,v+.0002);
        const normal=unit(cross(du.map((x,k)=>x-point[k]),dv.map((x,k)=>x-point[k])));
        this.vertices.push(...point, ...normal, shade, group);
        if (this.expansion) this.expansion.push(...(offsetAt ? offsetAt(v) : [0,0,0]));
      }
    }
    for (let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
      const a=start+j*width+i, b=a+width;
      this.indices.push(a,a+1,b,b,a+1,b+1);
    }
  }
  blob(p,r,shade,group,seed=0,rough=.055,rows=9,cols=15) {
    this.surface(rows,cols,(u,v)=>{
      const a=TAU*u, b=Math.PI*(.0002+.9996*v);
      const h=sin(b), x=h*cos(a), z=h*sin(a), y=cos(b);
      const k=1+rough*(sin(4*x+3*y+seed)*cos(5*z-2*x)+.5*sin(7*x+4*z+seed));
      return [p[0]+r[0]*x*k,p[1]+r[1]*y*k,p[2]+r[2]*z*k];
    },shade,group);
  }
  cutCell(x,y,z,r,h,shade,seed,angle) {
    // Preserve the cell outlines in the final close-up without retessellating the whole specimen.
    const close = Math.hypot(x + .24, z - .81) < .36;
    const sides = close ? 32 : 14;
    const ridge=a=>1+.075*cos(4*a+seed)+.035*sin(3*a-seed);
    const rim=(a,k)=>[x+r*k*ridge(a)*cos(a),z+r*k*.83*ridge(a)*sin(a)];
    const cut=.97;
    this.surface(close ? 8 : 5,sides,(u,v)=>{
      const a=TAU*u,b=cut+(Math.PI-.001-cut)*v;
      const [ex,ez]=rim(a,sin(b));
      return [ex,y+h*cos(b)+.13*(ex-x),ez];
    },shade,1);
    const height=(ex,ez)=>y+h*cos(cut)+.13*(ex-x)+.012*(ez-z);
    this.surface(2,sides,(u,v)=>{
      const [ex,ez]=rim(TAU*u,sin(cut)*v);
      return [ex,height(ex,ez)+.008*(1-v*v),ez];
    },shade+.065,1);
    const nx=x+.18*r*cos(angle),nz=z+.18*r*sin(angle);
    this.blob([nx,height(nx,nz)+.006,nz],[r*.34,.016,r*.26],.32+.035*cos(seed),1,seed,.06,close ? 8 : 5,close ? 22 : 11);
    this.blob([nx+.055*r,height(nx,nz)+.020,nz+.055*r],[r*.100,.006,r*.080],.21,1,seed,.04,3,7);
  }
  tube(path,radius,shade,group,steps=20,sides=6,offsetAt=null) {
    const ring = (t,a) => {
      const p=path(t), next=path(t+.0001);
      const tang=unit(next.map((x,k)=>x-p[k]));
      const axis=Math.abs(tang[1])>.92 ? [1,0,0]:[0,1,0];
      const n=unit(cross(tang,axis)), b=cross(tang,n);
      const rad=typeof radius==="function" ? radius(t): radius;
      return p.map((x,k)=>x+rad*(cos(a)*n[k]+sin(a)*b[k]));
    };
    this.surface(steps,sides,(u,v)=>ring(v,TAU*u),shade,group,offsetAt);
  }
}
const topHeight=(x,z)=>.18+.048*sin(x*2.6+z*1.3)+.034*cos(z*4.1-x*.65)+.019*sin(x*8+z*4);
function rim(a) {
  const c=cos(a),s=sin(a), n=.72;
  const edge=1+.026*sin(a*7+.6)+.017*sin(a*13-1.8)+.009*sin(a*31);
  return [2.12*Math.sign(c)*Math.abs(c)**n*edge,1.46*Math.sign(s)*Math.abs(s)**n*edge];
}
function tissue() {
  const mesh=new Mesh(), rnd=randomGenerator(42), bins=[];
  mesh.surface(14,104,(u,v)=>{
    const [ex,ez]=rim(TAU*u),x=ex*v,z=ez*v;
    return [x,topHeight(x,z),z];
  },.70,3);
  mesh.surface(10,104,(u,v)=>{
    const a=u*TAU, [ex,ez]=rim(a);
    const edge=1-.035*Math.pow(1-v,2)+.007*sin(60*a+v*5)+.006*sin(v*20+a*5);
    return [ex*edge, -.47+.035*sin(a*11)+(topHeight(ex,ez)+.47-.035*sin(a*11))*v,ez*edge];
  },.64,3);
  mesh.surface(2,104,(u,v)=>{const [x,z]=rim(-TAU*u);return [x*.965*v,-.47,z*.965*v];},.62,3);
  // Curved strands converge and diverge at the margins of gland-like nests.
  const nests=[[-1.12,-.62,.54,.36,.4],[.02,-.67,.57,.40,-.35],[1.14,-.12,.57,.43,.3],[-.65,.48,.64,.42,-.35],[.54,.63,.48,.31,.4]];
  const inside=(x,z)=>Math.pow(Math.abs(x)/2.05,2.78)+Math.pow(Math.abs(z)/1.37,2.78)<1;
  const clearance=(x,z)=>Math.min(...nests.map(([cx,cz,rx,rz,rot])=>{
    const dx=x-cx,dz=z-cz;
    return Math.hypot((dx*cos(rot)+dz*sin(rot))/rx,(-dx*sin(rot)+dz*cos(rot))/rz);
  }));
  for (let j=0;j<51;j++) {
    const layer=j/50,phase=rnd()*TAU;
    const path=t=>{
      const x=-2.2+4.4*t;
      const z=-1.43+2.86*layer+.10*sin(2.3*x+1.5*layer)+.12*sin(x*4+layer*9)+.023*sin(x*11+phase);
      return [x,topHeight(x,z)+.018,z];
    };
    let start=null;
    for(let k=0;k<=55;k++){
      const p=path(k/55), ok=inside(p[0],p[2]) && clearance(p[0],p[2])>1.02;
      if(ok && start===null)start=k;
      if((!ok || k===55) && start!==null){
        const from=start/55,to=(k-1)/55; start=null;
        const r=.009+rnd()*.008;
        if(to-from>.019)mesh.tube(t=>path(from+(to-from)*t),t=>r*(.2+.8*Math.max(0,sin(Math.PI*t))**.35),.53+rnd()*.27,3,Math.max(4,Math.ceil((to-from)*55)),5);
      }
    }
  }
  for (const [cx,cz,rx,rz,rot] of nests) {
    const at=(a,r)=>{
      const wobble=1+.07*sin(3*a+cx)+.06*cos(5*a+cz);
      const x=rx*r*cos(a)*wobble,z=rz*r*sin(a)*wobble;
      return [cx+x*cos(rot)-z*sin(rot),cz+x*sin(rot)+z*cos(rot)];
    };
    mesh.blob([cx,topHeight(cx,cz)+.025,cz],[rx*.84,.074,rz*.77],.35,1,cx);
    for(let row=0;row<2;row++) {
      const count=row ? 15 : 11;
      for(let i=0;i<count;i++){
        const a=TAU*(i+.43*row+rnd()*.18)/count;
        const [x,z]=at(a,row ? .90 : .55);
        const rad=.103+.043*rnd()+rx*.031;
        const height=.14+.067*rnd();
        const y=topHeight(x,z)+.103+.024*rnd()-.025*row;
        mesh.cutCell(x,y,z,rad,height,.58+.13*rnd(),rnd()*12,a);
      }
    }
  }
  for(let i=0;i<240;i++){
    const x=rnd()*3.98-1.99,z=rnd()*2.64-1.32;
    if(!inside(x,z) || clearance(x,z)<1.14)continue;
    if(bins.some(([a,b])=>Math.hypot(a-x,b-z)<.16))continue;
    bins.push([x,z]);
    const r=.065+.034*rnd(),y=topHeight(x,z)+r*.75;
    const close = Math.hypot(x + .24, z - .81) < .4;
    mesh.blob([x,y,z],[r,r*.9,r*.95],.32+.16*rnd(),2,rnd()*6,.16,close ? 15 : 7,close ? 24 : 11);
  }
  // Exposed side: layers of connective fibers and interrupted cell profiles.
  for(let j=0;j<8;j++){
    const row=(j+.5)/8;
    for(let s=0;s<8;s++){
      const begin=(s+rnd()*.08)/8,end=(s+.87+rnd()*.12)/8;
      mesh.tube(t=>{
        const a=TAU*(begin+(end-begin)*t),[x,z]=rim(a),v=row+.026*sin(a*10+j*.6)+.017*cos(a*23-j);
        const k=1-.035*(1-v)**2+.008*sin(a*60+v*5)+.009;
        return [x*k,-.47+.035*sin(a*11)+(topHeight(x,z)+.47-.035*sin(a*11))*v,z*k];
      },.006+rnd()*.004,.52+.19*rnd(),3,12,4);
    }
  }
  for(let i=0;i<128;i++){
    const a=rnd()*TAU,[x,z]=rim(a),v=.11+rnd()*.75;
    const k=1-.035*(1-v)**2+.012;
    const y=-.47+(topHeight(x,z)+.47)*v, r=.025+.025*rnd();
    mesh.blob([x*k,y,z*k],[r*1.35,r*.75,r],.39+.18*rnd(),3,rnd(),.12,4,7);
  }
  return {
    ...mesh.buffers(),
    // Tumor epithelium, immune cells, and extracellular matrix.
    colors: [[.87,.49,.47], [.10,.53,.53], [.91,.77,.55]],
    floor: -.52,
    frames: [
      {target:[0,.02,0], half:2.62, yaw:-.46, pitch:.54, lift:0},
      {target:[0,.28,0], half:2.50, yaw:.21, pitch:.31, lift:.49,
        anchor:[-.65,.91,.48], label:"Tumor cell nest"},
      {target:[-.53,.31,.58], half:1.16, yaw:-.25, pitch:.94, lift:.095,
        anchor:[-.266,.30,.919], label:"Immune cell at the nest margin"},
      {target:[-.25,.28,.81], half:.42, yaw:-.43, pitch:.66, lift:0,
        anchor:[-.266,.26,.919], label:"Immune cell"}
    ]
  };
}
function ecdna(){
  const mesh=new Mesh(true), rnd=randomGenerator(711);
  // Two sister chromatids, joined at the centromere; their surface relief is schematic.
  for(const side of [-1,1]){
    const curve=t=>{
      const y=t*2.94-1.47;
      const x=-.70+side*(.12+.48*Math.pow(Math.abs(y+.13)/1.6,1.17))+.125*sin(2.3*y);
      return [x,y,.13*cos(2.8*y+side*.55)+.13*side];
    };
    const rad=t=>.178+.021*sin(t*16+side)-.054*Math.exp(-((t-.46)**2)/.012);
    mesh.tube(curve,rad,.57+.05*side,1,62,20);
    for(let end of [0,1])mesh.blob(curve(end),[rad(end),rad(end)*.83,rad(end)],.60,1,end,.07);
    // Coiled surface relief makes the chromosome legible at small display sizes.
    const axis=[0,0,1];
    const filament=(t,phase)=>{
      const p=curve(t),q=curve(t+.0001),tang=unit(q.map((v,k)=>v-p[k])),n=unit(cross(tang,axis)),b=cross(tang,n);
      const a=TAU*15*t+.93*sin(20*t+.3*phase)+.52*sin(37*t+phase)+phase;
      const radius=rad(t)*(.91+.10*sin(100*t+phase));
      return p.map((v,k)=>v+radius*(cos(a)*n[k]+sin(a)*b[k]));
    };
    for(let j=0;j<3;j++)mesh.tube(t=>filament(t,j*TAU/3),.025+.007*rnd(),.49+j*.08,1,200,6);
  }
  // The separate circle shows a schematic local double helix without implying scale.
  const loop=(t,phase,amp=1)=>{
    const a=TAU*t,tw=a*18+phase,wiggle=1+.058*sin(3*a+.1)+.042*cos(2*a);
    const radial=.067*amp*cos(tw);
    const ex=(.72*wiggle+radial)*cos(a),ey=(.66*wiggle+radial)*sin(a);
    return [1.10+ex+.18*ey,.05+ey-.13*ex,.13*sin(a+.6)+.067*amp*sin(tw)];
  };
  // Widen the space between the two helical backbones in the detail view.
  // Each transverse connector follows its strand attachment points.
  const strandOffset = (t, phase) => {
    const spine = loop(t, 0, 0);
    return loop(t, phase).map((coordinate, i) => coordinate - spine[i]);
  };
  mesh.tube(t=>loop(t,0),.022,.33,2,420,8,t=>strandOffset(t,0));
  mesh.tube(t=>loop(t,Math.PI),.023,.60,2,420,8,t=>strandOffset(t,Math.PI));
  for(let i=0;i<106;i++){
    const a=loop(i/106,0),b=loop(i/106,Math.PI),spine=loop(i/106,0,0);
    const rung = t => a.map((x,k)=>x+(b[k]-x)*t);
    mesh.tube(rung,.011,.5,2,1,6,t=>rung(t).map((x,k)=>x-spine[k]));
  }
  const arc = loop(.14, 0, 0);
  return {
    ...mesh.buffers(),
    // Chromosome and circular ecDNA. The third group is unused in this scene.
    colors: [[.42,.44,.73], [.87,.56,.15], [1,1,1]],
    floor: -1.74,
    frames: [
      {target:[0,0,0], half:2.95, yaw:-.18, pitch:.17, separation:0, expansion:0},
      {target:[-.70,.025,0], half:2.86, yaw:.42, pitch:.13, separation:0, expansion:0,
        anchor:[-.70,-.13,.08], label:"Centromere region"},
      {target:[1.10,.04,0], half:1.31, yaw:-.32, pitch:.15, separation:1.18, expansion:0,
        anchor:loop(.15,0), label:"Circular ecDNA"},
      {target:arc, half:.47, yaw:.24, pitch:.19, separation:1.18, expansion:1.24,
        anchor:loop(15/106,0,0), label:"Base pair"}
    ]
  };
}
export function getScene(kind) {return kind==="ecdna"?ecdna():tissue();}
