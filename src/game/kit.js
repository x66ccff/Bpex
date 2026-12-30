// All kit parts use millimetres in local bone space. +Y is up, -Z is forward.
import * as THREE from 'three';
const mm=.001,pi=Math.PI;
export const vec=(x,y,z)=>new THREE.Vector3(x*mm,y*mm,z*mm);
export const signed=(x,e)=>Math.sign(x)*Math.abs(x)**e;
const attr=a=>new THREE.Float32BufferAttribute(a,3);
export const coal=0x1d2329,gun=0x434d51,iron=0x75838a,ivory=0xe4dfcd,copper=0xe1934e,black=0x10151c;

// Parametric cloth, visor and helmet surfaces share the same rectangular
// topology. Vertex tint carries contact shadows into the curved recesses.
export function surface(cols,rows,sample,reverse=false){
  const v=[],idx=[],shade=[],uv=[];
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const u=i/cols,t=j/rows,[x,y,z,k=1,r=1,g=1,b=1]=sample(u,t,i,j);
    v.push(x*mm,y*mm,z*mm);shade.push(k*r,k*g,k*b);uv.push(1-u,t);
    const a=j*(cols+1)+i,l=a+cols+1;
    if(i<cols&&j<rows){
      if(!reverse)idx.push(a,l,a+1,a+1,l,l+1);
      else idx.push(a,a+1,l,a+1,l+1,l);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setIndex(idx);geo.setAttribute('position',attr(v));geo.setAttribute('color',attr(shade));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
  return geo;
}

// One shared atlas for unit ID, service patches, serial labels and warning stencils.
export function kitMats(){
  const canvas=document.createElement('canvas');
  canvas.width=1024;canvas.height=512;
  const g=canvas.getContext('2d');
  g.textAlign='center';g.textBaseline='middle';
  const cells=[
    ['17','GALE','#f06627'],['09','NIGHTJAR','#4bc7cb'],['32','EGRET','#76e1ab'],['+','MED','#f5eacd'],
    ['BPEX','FLIGHT CREW','#f8e3c3'],['RESCUE','TRAUMA TEAM','#c9efd8'],['R-6','RANGE FINDER','#92cecf'],['//','HARNESS','#df904c'],
    ['S4','FIELD UNIT','#f1d4a1'],['AR-30','AUTO   I   5.6','#e1dedd'],['///','CAUTION','#ffc55b'],['X','RELEASE','#fff4c3'],
    ['A-9','JET PACK','#fff7db'],['03','BATTERY','#e6eaef'],['S.O.S','BPEX  RESCUE','#e3f1da'],['01','CRYO','#e8eedd']
  ];
  cells.forEach(([top,sub,col],i)=>{
    const x=i%4*256,y=Math.floor(i/4)*128;
    g.save();g.translate(x,y);
    g.fillStyle=i===3?'#237760':i===11?'#963b22':'#202832';
    g.fillRect(0,0,256,128);
    g.strokeStyle=col;g.lineWidth=2;g.strokeRect(9,10,238,108);
    g.globalAlpha=.79;
    for(let j=0;j<22;j++){
      g.fillStyle=j%5===2?'#c0804a':'#ccd6d7';
      g.fillRect(18+j*10,16,3+j%3,5);
    }
    g.fillStyle=col;g.globalAlpha=1;
    g.font='italic 950 '+(top.length>3?50:69)+'px Arial';
    g.fillText(top,128,58,217);
    g.font='bold 21px Consolas, monospace';
    g.fillText(sub,128,99,211);
    g.restore();
  });
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
  const decal=new THREE.MeshStandardMaterial({map:tex,roughness:.76,metalness:.1,side:THREE.DoubleSide});
  const glass=new THREE.MeshStandardMaterial({vertexColors:true,metalness:.72,roughness:.175,envMapIntensity:2.15});
  glass.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 vRef=reflect(-normalize(vViewPosition),normal);
      float fEdge=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      float sky=smoothstep(-.06,.25,vRef.y);
      float hLine=exp(-abs(vRef.y-.05)*28.);
      vec3 skyTint=mix(vec3(.11,.046,.022),vec3(.14,.27,.44),sky);
      vec3 coating=diffuseColor.rgb*(.14+sky*.32)+skyTint*(.22+.6*fEdge)+vec3(.35,.22,.11)*hLine;
      float strip=abs(vRef.y-.34+.19*vRef.x);
      coating+=vec3(.93,.96,1.)*(1.-smoothstep(.013,.022,strip))*smoothstep(-.68,-.12,vRef.x)*.46;
      outgoingLight=outgoingLight*.76+coating;
      #include <opaque_fragment>
    `);
  };
  return {decal,glass};
}

export function tailored(B,m,P,team){
  const A=m.paint,F=m.fabric,G=m.glow,V=m.glass;
  const box=(w,h,d,x,y,z,c,mat=A,bevel=0,o={})=>
    B.box(w*mm,h*mm,d*mm,x*mm,y*mm,z*mm,c,mat,{bevel:bevel*mm,seg:1,...o});
  const oval=(w,h,d,x,y,z,c,mat=A,o={})=>
    B.sphere(mm,x*mm,y*mm,z*mm,c,mat,{seg:14,sx:w,sy:h,sz:d,...o});
  const disc=(r,depth,x,y,z,c,mat=A,o={})=>
    B.cyl(r*mm,r*mm,depth*mm,x*mm,y*mm,z*mm,c,mat,{rx:pi/2,seg:14,...o});
  const panel=(p,d,x,y,z,c,mat=A,bevel=1.5,o={})=>
    B.extrude(p.map(([a,b])=>[a*mm,b*mm]),d*mm,x*mm,y*mm,z*mm,c,mat,{bevel:bevel*mm,bevelSeg:1,...o});
  const light=(g,k=3.2)=>{
    const col=g.attributes.color.array;
    for(let i=0;i<col.length;i++)col[i]*=k;
    return g;
  };
  const tube=(pts,r,c,mat=A,n=10,sides=6)=>{
    const curve=new THREE.CatmullRomCurve3(pts.map(p=>vec(...p)),false,'catmullrom',.42);
    return B.geo(new THREE.TubeGeometry(curve,n,r*mm,sides,false),0,0,0,c,mat);
  };
  const wrap=(profiles,c,mat=A,n=22,e=.9,edit=null)=>{
    const geo=surface(n,profiles.length-1,(u,t,i,j)=>{
      const [y,w,f,b=f,k=1,zc=0]=profiles[j],a=u*pi*2-pi;
      const x=w*signed(Math.sin(a),e),z=-(Math.cos(a)>0?f:b)*signed(Math.cos(a),e)+zc;
      return edit?edit(x,y,z,k,a,t,i,j):[x,y,z,k];
    });
    const {normal}=geo.attributes;
    for(let j=0;j<profiles.length;j++){
      const a=j*(n+1),b=a+n;
      const v=new THREE.Vector3().fromBufferAttribute(normal,a).add(new THREE.Vector3().fromBufferAttribute(normal,b)).normalize();
      normal.setXYZ(a,v.x,v.y,v.z);normal.setXYZ(b,v.x,v.y,v.z);
    }
    return B.geo(geo,0,0,0,c,mat,{keepColor:true});
  };
  const patch=(id,w,h,x,y,z,o={})=>{
    const geo=new THREE.PlaneGeometry(w*mm,h*mm), uv=geo.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,(id%4+.018+.964*uv.getX(i))*.25,1-(Math.floor(id/4)+.032+.936*(1-uv.getY(i)))*.25);
    return B.geo(geo,x*mm,y*mm,z*mm,0xffffff,m.decal,{ry:pi,keepUV:true,...o});
  };
  const hinge=(x,y,z,r=4)=>{
    disc(r,2.4,x,y,z,iron,A,{seg:8});
    disc(r*.54,1,x,y,z-1.35,coal,A,{seg:6});
  };
  return {B,m,P,team,A,F,G,V,box,oval,disc,panel,light,tube,wrap,patch,hinge};
}
