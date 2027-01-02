// GPU procedural PBR texture sets. Each surface is a GLSL function evaluated on a
// fullscreen triangle into three render targets: albedo (sRGB), normal, ORM (ao/rough/metal).
import * as THREE from 'three';
import { NOISE } from './glsl.js';

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// Every surface: void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao)
export const SURFACES = {
  sand: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    float big = fbm(uv * 4., vec2(4.), 5);
    float fine = fbm(uv * 32., vec2(32.), 4);
    float warp = gfbm(uv * 3., vec2(3.), 4);
    float rip = sin((uv.y * 17. + warp * 3.4 + uv.x * 2.) * 6.28318) * .5 + .5;
    rip = pow(rip, 1.6);
    vec2 w = worley(uv * 46., vec2(46.));
    float peb = (1.-smoothstep(.08,.42,w.x)) * step(.62, hash12(floor(mod(uv * 46. + .0, 46.))));
    vec2 w2 = worley(uv * 13., vec2(13.));
    float stone = (1.-smoothstep(.05,.3,w2.x)) * step(.86, hash12(floor(mod(uv * 13., 13.)) + 7.1));
    h = big * .35 + rip * .076 * (1. - stone) + fine * .21 + peb * .036 + stone * .14;
    vec3 a = vec3(.52, .31, .17), b = vec3(.66, .43, .25), c = vec3(.40, .23, .13);
    alb = mix(a, b, smoothstep(.25, .75, big + fine * .3));
    alb = mix(alb, c, smoothstep(.55, .95, 1. - rip) * .18);
    alb *= .86 + .28 * fine;
    alb = mix(alb, vec3(.30, .21, .15) * (.8 + .4 * hash12(floor(uv * 46.))), peb * .22);
    alb = mix(alb, vec3(.40, .27, .19) * (.75 + .5 * fine), stone*.76);
    rough = .93 - stone * .12 - peb * .1; metal = 0.;
    ao = 1. - (1. - smoothstep(.0, .5, h)) * .35;
  }`,
  bark: /* glsl */ `
  // Elongated islands of dry bark divided by deep, meandering fissures.
  void surf(vec2 uv,out vec3 alb,out float h,out float rough,out float metal,out float ao){
    vec2 q=vec2(7.,4.);
    float twist=gfbm(uv*q,q,4);
    vec2 b=uv+vec2(.042,.031)*twist;
    vec2 size=vec2(35.,9.);
    vec2 cell=worley(b*size,size);
    float cut=1.-smoothstep(.015,.154,cell.y-cell.x);
    float grain=fbm(b*vec2(128.,18.),vec2(128.,18.),3);
    float plate=fbm(uv*vec2(19.,5.),vec2(19.,5.),5);
    float weather=fbm(uv*5.,vec2(5.),4);
    float fibre=smoothstep(.327,.683,grain);
    float lift=smoothstep(.164,.63,cell.x);
    float chip=smoothstep(.632,.75,plate+fibre*.061);
    float rift=cut*(.19+.73*smoothstep(.21,.69,plate));
    h=.029*plate+.017*fibre-.039*rift+.032*lift-.026*chip;
    alb=mix(vec3(.198,.121,.081),vec3(.491,.361,.263),.094+.38*plate+.417*fibre+.239*lift);
    alb=mix(alb,vec3(.582,.496,.411),.39*smoothstep(.45,.829,weather)+.23*chip);
    alb*=1.-.598*rift;
    rough=.89+.102*(1.-fibre);metal=0.;ao=.97-.49*rift;
  }`,
  rock: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    // layered sandstone: horizontal strata (v axis = world up on walls), vertical fractures, erosion grit
    float warp = gfbm(uv * 3., vec2(3.), 5);
    float n = gfbm(uv * 6., vec2(6.), 6) * .5 + .5;
    float ly = uv.y * 9. + warp * 1.15;
    float li = floor(ly), lf = fract(ly);
    float lip = smoothstep(.0, .06, lf) * (1. - smoothstep(.82, 1., lf));
    float bulge = sin(lf * 3.14159);
    vec2 w = worley(vec2(uv.x * 5., uv.y * 3.) + warp * .9, vec2(5., 3.));
    float frac = mix(1., smoothstep(.0, .05, w.y - w.x), .55);
    vec2 w2 = worley(uv * 18. + warp, vec2(18.));
    float pit = smoothstep(.25, .0, w2.x);
    float grit = fbm(uv * 64., vec2(64.), 3);
    h = lip * .18 + bulge * .16 + n * .68 + frac * .55 - pit * .08 + grit * .07;
    float band = hash12(vec2(mod(li, 9.), 3.7));
    vec3 c1 = vec3(.56, .28, .16), c2 = vec3(.70, .44, .28), c3 = vec3(.47, .22, .13), c4 = vec3(.78, .58, .42);
    alb = band < .3 ? c1 : band < .55 ? c2 : band < .8 ? c3 : c4;
    alb = mix(alb, mix(c1, c2, n), .72);
    alb *= .6 + .58 * n;
    alb *= .5 + .5 * frac;
    alb *= mix(.82, 1., lip);
    alb *= .9 + .2 * grit;
    float desert = smoothstep(.55, .8, fbm(uv * 5. + 2.3, vec2(5.), 4));
    alb = mix(alb, alb * vec3(.55, .5, .48), desert * .35);
    rough = .9 - bulge * .06; metal = 0.;
    ao = mix(.5, 1., frac) * mix(.75, 1., lip) * (1. - pit * .3);
  }`,
  concrete: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    float n = fbm(uv * 8., vec2(8.), 6);
    float fine = fbm(uv * 64., vec2(64.), 3);
    vec2 w = worley(uv * 70., vec2(70.));
    float pore = smoothstep(.12, .0, w.x) * step(.55, hash12(floor(uv * 70.)));
    vec2 g = abs(fract(uv * 2.) - .5);
    float seam = smoothstep(.494, .5, max(g.x, g.y));
    vec2 tie = fract(uv * 4.) - .5;
    float hole = smoothstep(.05, .035, length(tie));
    float stain = smoothstep(.45, .8, fbm(uv * 3. + vec2(0., uv.y * 2.), vec2(3.), 5));
    h = .6 + n * .2 + fine * .08 - pore * .3 - seam * .5 - hole * .4;
    alb = vec3(.58, .56, .52) * (.84 + .22 * n + .1 * fine);
    alb = mix(alb, vec3(.36, .31, .27), stain * .45);
    alb *= 1. - seam * .4 - hole * .5 - pore * .3;
    rough = .86 + .1 * fine - stain * .1; metal = 0.;
    ao = 1. - seam * .5 - hole * .6 - pore * .4;
  }`,
  paint: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    float n = fbm(uv * 5., vec2(5.), 5);
    float fine = fbm(uv * 48., vec2(48.), 4);
    // crisp industrial panel seams & subtle rivets
    vec2 g = abs(fract(uv * 2.) - .5);
    float seam = smoothstep(.492, .5, max(g.x, g.y));
    float scratch = 0.;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      vec2 r = uv * vec2(2., 42. + fi * 17.) + vec2(fi * 3.7, 0.);
      float s = vnoise(vec2(r.x * 3., r.y), vec2(6., 42. + fi * 17.));
      scratch += smoothstep(.77, .91, s) * step(.51, vnoise(uv * 5. + fi, vec2(5.)));
    }
    float streak = fbm(vec2(uv.x * 18., uv.y * 1.5), vec2(18., 2.), 4);
    float dust = smoothstep(.48, .82, fbm(uv * 4. + 1.3, vec2(4.), 5));
    float chip=smoothstep(.68,.86,fine*.56+streak*.22+n*.22+seam*.28);
    scratch=clamp(scratch+chip,0.,1.);
    h = .5 + fine * .078 - seam * .38 - scratch * .19;
    vec3 paint = vec3(.93, .92, .89) * (.78 + .34 * n);
    vec3 bare = vec3(.62, .63, .65) * (.85 + .3 * fine);
    alb = mix(paint, bare, clamp(scratch * .45, 0., 1.));
    alb = mix(alb, alb * vec3(.90, .83, .76), dust * .56);
    alb *= 1. - smoothstep(.5, .85, streak) * .32 - seam * .35;
    rough = mix(.42 + .18 * fine + .14 * dust, .28, clamp(scratch * .5, 0., 1.));
    metal = clamp(scratch * .6 + (1. - dust) * .08, 0., 1.);
    ao = 1. - seam * .38;
  }`,
  corrugated: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    float x = fract(uv.x * 16.);
    float prof = smoothstep(.0, .18, x) * (1. - smoothstep(.5, .68, x));
    float n = fbm(uv * 6., vec2(6.), 6);
    float fine = fbm(uv * 48., vec2(48.), 4);
    float rust = smoothstep(.7, .86, fbm(uv * 5. + vec2(0., uv.y * 3.), vec2(5.), 6) + fine * .12);
    float dent = gfbm(uv * 3., vec2(3.), 3);
    float streak = fbm(vec2(uv.x * 32., uv.y * 1.), vec2(32., 1.), 4);
    h = prof * .7 + dent * .1 + fine * .03 - rust * .05;
    alb = vec3(.9, .89, .86) * (.85 + .15 * n);
    alb *= 1. - smoothstep(.4, .85, streak) * .28 * (1. - uv.y * .3);
    alb = mix(alb, vec3(.33, .17, .09) * (.7 + .6 * fine), rust * .85);
    rough = mix(.5 + .15 * fine, .9, rust); metal = rust * .1;
    ao = mix(.62, 1., prof) * (1. - rust * .1);
  }`,
  gunmetal: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    float n = fbm(uv * 8., vec2(8.), 5);
    float stip = vnoise(uv * 256., vec2(256.));
    float scratch = 0.;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float a = fi * 1.7;
      vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * (uv - .5);
      float s = vnoise(vec2(r.x * 6., r.y * 220.), vec2(1e4));
      scratch += smoothstep(.8, .94, s) * smoothstep(.5, .7, vnoise(uv * 4. + fi * 3., vec2(4.)));
    }
    float wear = smoothstep(.62, .75, fbm(uv * 12., vec2(12.), 5));
    h = .5 + stip * .045 - scratch * .17;
    alb = vec3(.88) * (.74 + .39 * n);
    alb = mix(alb, vec3(1.2), wear * .25);
    alb = mix(alb, vec3(1.6), clamp(scratch, 0., 1.) * .5);
    rough = .5 + stip * .18 - wear * .18 - scratch * .2; metal = clamp(wear * .6 + scratch, 0., 1.);
    ao = 1.;
  }`,
  // Body armour: fine aggregate in the coating, salt blooms and scattered
  // exposed metal. No architectural grid or repeating panel lines on textiles.
  shell: /* glsl */ `
  void surf(vec2 uv,out vec3 alb,out float h,out float rough,out float metal,out float ao){
    float n=fbm(uv*6.,vec2(6.),5);
    float grain=vnoise(uv*223.,vec2(223.));
    float soot=fbm(uv*vec2(21.,9.),vec2(21.,9.),4);
    float fray=fbm(uv*39.,vec2(39.),4);
    vec2 f=mat2(2.,1.,-1.,2.)*uv;
    float scrape=vnoise(f*vec2(9.,91.),vec2(9.,91.));
    float line=smoothstep(.77,.96,scrape)*smoothstep(.48,.69,n);
    float flake=smoothstep(.654,.82,.47*fray+.27*soot+.26*grain+.43*line);
    float ash=smoothstep(.43,.82,n*.64+.36*grain);
    float stain=smoothstep(.48,.77,soot+.29*(grain-.5));
    h=.46+.056*grain+.091*fray-.167*flake-.133*line;
    alb=vec3(.94,.925,.89)*(.71+.45*fray+.18*(grain-.5))*(1.-.45*stain);
    alb*=mix(vec3(1.),vec3(.86,.79,.68),ash);
    rough=mix(.39+.28*n+.076*grain,.25,flake);
    metal=clamp(.045+.87*flake+.42*line,0.,1.);
    ao=1.-.24*stain-.4*line;
  }`,
  fabric: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    vec2 p = uv * 96.;
    float wx = sin(p.x * 6.28318) * .5 + .5, wy = sin(p.y * 6.28318) * .5 + .5;
    float checker = step(.5, fract((floor(p.x) + floor(p.y)) * .5));
    float weave = mix(wx, wy, checker);
    float n = fbm(uv * 6., vec2(6.), 5);
    float dirt = smoothstep(.5, .85, fbm(uv * 4. + 2., vec2(4.), 5));
    h = weave * .5 + n * .2;
    alb = vec3(.85) * (.8 + .2 * weave) * (.9 + .15 * n);
    alb = mix(alb, vec3(.42, .34, .27), dirt * .4);
    rough = .92; metal = 0.;
    ao = .8 + .2 * weave;
  }`,
  plate: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    // tread / anti-slip plate for floors & catwalks
    vec2 p = uv * 12.;
    vec2 c = fract(p) - .5; float odd = mod(floor(p.x) + floor(p.y), 2.);
    float a = odd > .5 ? .785 : -.785;
    vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * c;
    float bar = smoothstep(.09, .05, abs(r.y)) * smoothstep(.36, .3, abs(r.x));
    float n = fbm(uv * 6., vec2(6.), 5);
    float rust = smoothstep(.62, .8, n + fbm(uv * 30., vec2(30.), 3) * .2);
    h = .4 + bar * .4 - rust * .05;
    alb = vec3(.55, .55, .55) * (.8 + .3 * n);
    alb = mix(alb, vec3(.32, .2, .12), rust * .7);
    rough = mix(.45, .85, rust) - bar * .1; metal = 1. - rust;
    ao = 1. - (1. - bar) * .2;
  }`,
  asphalt: /* glsl */ `
  void surf(vec2 uv, out vec3 alb, out float h, out float rough, out float metal, out float ao){
    vec2 w = worley(uv * 90., vec2(90.));
    float agg = smoothstep(.5, .1, w.x);
    float n = fbm(uv * 5., vec2(5.), 6);
    float crack = smoothstep(.015, .0, abs(gfbm(uv * 4., vec2(4.), 6))) * smoothstep(.4, .7, n);
    h = .5 + agg * .2 - crack * .4 + n * .1;
    alb = vec3(.16, .155, .15) * (.75 + .5 * hash12(floor(uv * 90.)) * agg + .3 * n);
    alb *= 1. - crack * .4;
    rough = .9 - agg * .1; metal = 0.;
    ao = 1. - crack * .5;
  }`,
};

export class TextureFactory {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g, null);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.cache = {};
  }
  target(size, count=1) {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      count,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      depthBuffer: false,
      anisotropy: this.aniso,
    });
    return rt;
  }
  run(frag, rt, uniforms = {}) {
    const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.quad.material = m;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(prev);
    m.dispose();
    return rt.texture;
  }
  // returns { map, normalMap, orm }
  set(name, size = 1024, normalStrength = 4) {
    if (this.cache[name]) return this.cache[name];
    // Evaluate the high-frequency procedural material once. The otherwise
    // unused alphas carry the high and low bytes of height in [-1,3].
    // A shared pass reads the four exact neighbours, wrapping across tile seams.
    const rt=this.target(size,2);
    const [map,orm]=rt.textures;
    map.colorSpace=THREE.SRGBColorSpace;
    this.run('in vec2 vUv;\n'+NOISE+SURFACES[name]+`
      layout(location=0) out vec4 base;
      layout(location=1) out vec4 props;
      void main(){
        vec3 a; float h,r,m,o;
        surf(fract(vUv),a,h,r,m,o);
        float v=round(clamp(h*.25+.25,0.,1.)*65535.);
        base=vec4(clamp(a,0.,1.),floor(v/256.)/255.);
        props=vec4(clamp(o,0.,1.),clamp(r,.04,1.),clamp(m,0.,1.),mod(v,256.)/255.);
      }`,rt);
    const normalMap=this.run(`
      uniform sampler2D uBase,uProps;
      uniform float uStrength;
      out vec4 result;
      float H(ivec2 delta){
        ivec2 size=textureSize(uBase,0);
        ivec2 p=(ivec2(gl_FragCoord.xy)+size+delta)%size;
        return (256.*texelFetch(uBase,p,0).a+texelFetch(uProps,p,0).a)*(4./257.);
      }
      void main(){
        vec2 d=vec2(H(ivec2(-1,0))-H(ivec2(1,0)),H(ivec2(0,-1))-H(ivec2(0,1)));
        result=vec4(normalize(vec3(d*uStrength,1.))*.5+.5,1.);
      }`, this.target(size), {uBase:{value:map},uProps:{value:orm},uStrength:{value:normalStrength*size/1024}});
    return (this.cache[name]={map,normalMap,orm});
  }
  // arbitrary 2D canvas texture helper
  static canvas(w, h, draw, srgb = true) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  }
}
