import * as THREE from 'three';

// A self-contained portrait stage. Screen-space silk and smoke stay behind the rig.
export class Portrait {
  constructor(engine, factory) {
    const scene = engine.lobby;
    this.camera = engine.camera;
    this.actors = [0,1,2].map(legend => {
      const actor = factory.create({legend, ally:true});
      scene.add(actor.root);
      return actor;
    });
    const light = (col, intensity, x,y,z) => {
      const l = new THREE.DirectionalLight(col,intensity);
      l.position.set(x,y,z);
      scene.add(l);
      return l;
    };
    light(0xffe7be,4.2,-3,4,3);
    light(0x94cfff,2.2,3,1,2);
    light(0x68cbff,6.2,3,2,-3);
    this.rim = light(0xff4316,11,-3,1,-2);
    this.u = { win:{value:0},t:{value:0}, ratio:{value:1}, ink:{value:new THREE.Color()} };
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
      uniforms:this.u, depthWrite:false, depthTest:false,
      vertexShader:`varying vec2 v;
        void main(){v=uv; gl_Position=vec4(position.xy,.9999,1.);}`,
      fragmentShader:`
      varying vec2 v;
      uniform float ratio,t,win;
      uniform vec3 ink;
      float rand(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      float noise(vec2 p){
        vec2 i=floor(p),a=fract(p);a=a*a*(3.-2.*a);
        return mix(mix(rand(i),rand(i+vec2(1,0)),a.x),mix(rand(i+vec2(0,1)),rand(i+1.),a.x),a.y);
      }
      float haze(vec2 p){
        float f=0.,a=.55;
        for(int i=0;i<5;i++){f+=a*noise(p);p=mat2(1.7,-1.1,1.1,1.7)*p+2.;a*=.5;}
        return f;
      }
      void main(){
        vec2 p=(v-.5)*vec2(ratio,1.);
        float f=haze(p*4.+vec2(t*.043,-t*.06));
        float x=p.x-p.y*.16+.014*sin(6.*p.y+t*.6);
        float d=abs(x);
        float fray=noise(p*vec2(470.,48.));
        float silk=1.-smoothstep(.293,.297,d+fray*.018);
        silk+=step(.304,d)*step(d,.317);
        float pleat=.79+.16*sin(38.*x+f*2.)+.05*cos(110.*x);
        float stripe=abs(d-.19-p.y*.52);
        float emblem=1.-smoothstep(.063,.065,stripe);
        float grit=noise(p*310.)*.45+fray*.25+f*.3;
        vec3 sky=mix(vec3(.005,.012,.024),vec3(.27,.41,.52),f*f);
        sky+=vec3(.48,.62,.8)*exp(-4.*length(p-vec2(.23,.15)))*f;
        sky+=vec3(.02,.04,.057)*step(.6,fract(4.*x));
        vec3 flag=mix(ink,vec3(1.,.91,.71),emblem*step(.32,grit)*.79)*pleat*(.22+grit*.56);
        vec3 c=mix(sky,flag,silk*step(.19,grit));
        c+=ink*.95*exp(-6.*length(p+vec2(.28,.13)))*f;
        c*=smoothstep(-.65,.08,p.y+f*.26);
        for(int i=0;i<3;i++){
          float k=float(i);
          vec2 a=p*(9.+k*12.)+vec2(sin(t*.4+k),-t*(.49+k*.3));
          vec2 b=floor(a);
          float h=rand(b);
          vec2 s=fract(a)-vec2(.12+.75*h,.12+.75*rand(b+7.));
          float l=length(s*vec2(1.,.52));
          c+=vec3(2.,.58,.12)*step(.76,h)*(.6+.4*sin(t*2.+h*180.))*exp(-l*65.);
        }
        if(win>.5){
          float depth=smoothstep(.1,2.55,t);
          vec2 uv=vec2(p.x*1.42,p.y);
          float b=abs(fract(uv.x+.5)-.5);
          float cut=abs(b-d*.11);
          float stripe=1.-smoothstep(.255,.26,cut+fray*.017);
          float chevron=abs(abs(uv.x)-.25-p.y*.76);
          float seams=step(.279,b)*step(b,.295);
          vec3 cloth=mix(vec3(.46,.059,.006),vec3(.98,.354,.031),pow(1.-b,6.));
          cloth*=pleat*(.22+grit*.69+.54*depth);
          cloth+=vec3(.99,.82,.47)*step(chevron,.071)*step(.33,grit)*pleat;
          vec3 bg=mix(vec3(.009,.027,.044),vec3(.21,.38,.436),f*f);
          c=mix(bg,cloth,stripe*step(.172,grit));
          c+=seams*vec3(.78,.38,.024)*smoothstep(-.6,.29,p.y);
          c+=vec3(.938,.376,.083)*exp(-4.*length(p-vec2(.21,.13)))*f;
          c+=vec3(.87,.808,.53)*pow(f,1.5)*(1.-smoothstep(-.39,.25,p.y));
          c+=vec3(1.,.61,.32)*pow(max(0.,sin(p.x*15.+p.y*5.+.84*t)),28.)*.165;
          for(int j=0;j<3;j++){
            float n=float(j),spin=t*(2.2+.48*n);
            vec2 a=p*(9.+n*14.)+vec2(-t+.33*sin(spin*.74+p.y*8.),t*(.953+n*.772));
            vec2 k=floor(a);float h=rand(k);
            vec2 s=fract(a)-vec2(.23+.47*h,.23+.43*rand(k+1.));
            float r=spin+h*77.;
            s=mat2(cos(r),sin(r),-sin(r),cos(r))*s;
            float fleck=(1.-smoothstep(.024,.034,abs(s.x)))*(1.-smoothstep(.028,.068,abs(s.y)));
            c+=step(.65,h)*vec3(3.1,1.89,.55)*fleck*abs(cos(2.*r));
          }
          c*=smoothstep(-.53,-.146,p.y+f*.125);
        }
        gl_FragColor=vec4(c,1.);
      }`
    }));
    wall.frustumCulled=false;
    wall.renderOrder=-10;
    scene.add(wall);
    this.mx=this.my=this.x=this.y=0;
    window.addEventListener('pointermove', e=>{
      this.mx=e.clientX/innerWidth-.5;
      this.my=e.clientY/innerHeight-.5;
    });
  }
  // Render squad portraits from the actual rigs once, including their signature colours.
  thumbnails(engine) {
    const r=engine.renderer, N=144, old=r.getRenderTarget(), mapping=r.toneMapping;
    const camera=new THREE.PerspectiveCamera(16,1,.02,6);
    camera.position.set(-.21,1.68,1.51);
    camera.lookAt(0,1.63,0);
    const rt=new THREE.WebGLRenderTarget(N,N,{samples:4});
    rt.texture.colorSpace=THREE.SRGBColorSpace;
    r.toneMapping=THREE.ACESFilmicToneMapping;
    const result=this.actors.map((a,i)=>{
      this.select(i);
      a.root.rotation.y=Math.PI-.17;
      a.update(.04,{portrait:true,aimPitch:-.06});
      r.setRenderTarget(rt); r.clear();
      r.render(engine.lobby,camera);
      const bytes=new Uint8Array(4*N*N);
      r.readRenderTargetPixels(rt,0,0,N,N,bytes);
      const cv=document.createElement('canvas');
      cv.width=cv.height=N;
      const ctx=cv.getContext('2d',{willReadFrequently:true}), data=ctx.createImageData(N,N);
      for(let j=0;j<N;j++) data.data.set(bytes.subarray(j*4*N,(j+1)*4*N),4*N*(N-1-j));
      ctx.putImageData(data,0,0);
      // The HUD always presents portraits in a slanted frame.
      ctx.globalCompositeOperation='destination-in';
      ctx.beginPath();ctx.moveTo(.11*N,0);ctx.lineTo(N,0);
      ctx.lineTo(.89*N,N);ctx.lineTo(0,N);ctx.closePath();ctx.fill();
      return cv;
    });
    r.toneMapping=mapping;
    r.setRenderTarget(old);
    rt.dispose();
    return result;
  }
  select(i) {
    this.u.win.value=0;this.rim.intensity=11;
    this.actors.forEach((a,j)=>{a.setVisible(i===j);a.root.position.set(0,0,0);a.root.rotation.set(0,Math.PI,0)});
    this.actor=this.actors[i];
    this.actor.gear.clench(false);
    this.u.ink.value.set([0xe83812,0x008ba8,0x0f9e75][i]);
    this.rim.color.copy(this.u.ink.value);
    this.entry=1;
  }
  update(dt,t) {
    const cam=this.camera, a=this.actor;
    this.entry*=Math.exp(-dt*6);
    this.x=THREE.MathUtils.damp(this.x,this.mx,5,dt);
    this.y=THREE.MathUtils.damp(this.y,this.my,5,dt);
    this.u.ratio.value=cam.aspect;
    this.u.t.value=t;
    cam.position.set(this.x*.1,1.38+this.y*.05,2.22+this.entry*.32);
    cam.lookAt(-.018,1.36,0);
    cam.fov=31+Math.max(0,1.5-cam.aspect)*10;
    cam.updateProjectionMatrix();
    a.root.rotation.y=Math.PI-.14+this.x*.26-this.entry*.45+Math.sin(t*.45)*.04;
    a.update(dt,{portrait:true,lookX:this.x,entry:this.entry,aimPitch:-.12+Math.sin(t*1.3)*.035-this.y*.14, lod:0});
  }
}
