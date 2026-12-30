// The origin stays fixed after a cast. Sample the front and the afterglow
// from the scene depth, including walls, moving actors and terrain.
export const fields=/* glsl */`
uniform vec4 uTactical,uUltimate;
uniform float uOperator,uSurge;
vec3 emitter(){
  return uOperator<.5?vec3(1.,.315,.038):(uOperator<1.5?vec3(.033,.78,1.):vec3(.117,1.,.526));
}
float stroke(float v,float w,float aa){return 1.-smoothstep(w,w+aa,abs(v));}
vec3 footprint(vec4 pulse,vec3 wp,float z,bool ult){
  float age=pulse.w;
  if(age<.0 || age>1.7 || (uOperator<.5&&!ult))return vec3(0.);
  bool ping=uOperator>.5&&uOperator<1.5;
  bool medic=uOperator>1.5;
  float reach=ult?(ping?129.:(medic?52.:44.)):(ping?55.:22.);
  float span=ult?1.62:(ping?1.19:.891);
  float phase=clamp((age-.051)/(span-.051),0.,1.);
  if(phase<=0.||phase>=1.)return vec3(0.);
  vec3 d=wp-pulse.xyz;
  float radius=reach*phase*(1.51-.51*phase);
  float dist=length(vec3(d.x,d.y*.48,d.z));
  float trail=radius-dist;
  if(trail< -2.1 || trail>21.)return vec3(0.);
  float px=clamp(z*.004,.012,.39);
  float rim=stroke(trail,.052+.003*dist,px);
  float front=exp(-abs(trail)*2.8);
  float tail=smoothstep(-.24,.42,trail)*exp(-max(0.,trail)*.276);
  float second=stroke(trail-1.11,.027,px);
  vec3 uv=abs(fract(d*.835+.5)-.5);
  float grid;
  if(ping){
    float seams=stroke(min(uv.x,uv.z),.006,.022+px*.41);
    float stripe=stroke(uv.y,.014,.01+px*.36);
    grid=.117+.27*seams+.324*stripe;
  }else if(medic){
    vec2 cell=uv.xz+uv.yy*.044;
    float plus=stroke(min(cell.x,cell.y),.021,.018+px*.19)*stroke(max(cell.x,cell.y),.116,.015+px*.32);
    grid=.115+.789*plus;
  }else{
    grid=.135+.336*stroke(abs(fract(atan(d.z,d.x)*8.594+.25)-.5),.024,.032);
  }
  float gain=smoothstep(0.,.052,phase)*(1.-smoothstep(.76,1.,phase))*(1.-.525*uAds);
  vec3 col=emitter()*(front*.64+tail*grid+.29*second);
  return gain*(col+rim*mix(emitter(),vec3(1.),.415)*.941);
}
// Directional streaks around the peripheral field, leaving the optic clear.
vec3 slipstream(vec2 c,float edge){
  float power=uBoost+uSurge*.41;
  if(power<.008||edge<.003)return vec3(0.);
  vec2 p=c*vec2(uAspect,1.);
  float theta=atan(p.y,p.x);
  float radial=length(c*vec2(1.12,1.));
  float row=theta*37.242;
  float spread=fract(sin(floor(row)*8.301)*313.26);
  float seed=fract(spread*7.4);
  float streak=pow(1.-2.*abs(fract(row)-.5),2.+5.*spread);
  float phase=fract(radial*(1.2+seed)-uTime*(1.2+spread*1.7)+13.41*spread);
  float lance=smoothstep(.35,.994,phase)*streak*step(.63,seed);
  return (vec3(1.,.396,.121)*(.14+1.72*lance)+.245*lance)*edge*power;
}
`;
