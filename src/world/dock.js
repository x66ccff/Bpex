import {assemble} from './assemblies.js';
// Loading docks cut into the two northern hills. The deck and retaining
// faces share a collider. Treads follow a recessed grade under both stairs.
import {heightAt,hardstand} from './terrain.js';
import {decks} from './access.js';
import {solid} from './structures.js';

export function loadingDock(W,side,accent){
  return assemble('dock',()=>{
  const {B,D}=W;
  const top=heightAt(side*28,-24)+.148;
  const rail=0x263849,steel=0x566268,edge=0xd5ad38;
  // The uphill edge nearly touches the hillside. Route to the open landing
  // rather than snapping to a ground cell through the back wall.
  const turns=[[{x:side*27.73,z:-18.29,y:top},{x:side*25.36,z:-18.23,y:top}]];
  // One-way drops, also climbable when the toe of the ledge is high enough.
  for(const [m,z,dx,dz] of [[19.37,-16.25,1.2,0],[19.37,-17.94,1.2,0],
    [20.33,-15.08,0,-1.22],[22.63,-15.08,0,-1.22],[25.31,-15.08,0,-1.22]]){
    const x=m*side;
    turns.push([{x,z,y:heightAt(x,z)},{x:x+dx*side,z:z+dz,y:top,vault:true}]);
  }
  decks.push({apron:true,x:side*22.977,z:-17.367,w:2.915,d:1.604,y:top,turns});
  B.push(side*22.977,0,-17.367);
  B.box(5.83,top+.51,3.208,0,(top-.51)*.5,0,0x958e82,'concrete',{grad:.47});
  solid(W,0,-.51,0,5.83,top+.51,3.208,{kind:'floor',ledge:true});
  B.box(5.859,.118,3.237,0,top-.05,0,0xadb0a6,'concrete');
  for(const x of [-1.92,0,1.92])B.box(.027,.012,3.12,x,top+.01,0,steel,'metal');
  const face=(L,z,count)=>{
    const step=L/count;
    B.push(0,top,z);
    B.box(L,.136,.139,0,-.11,0,rail,'metal');
    B.box(L,.084,.054,0,-.115,.076,accent,'paint');
    for(let k=0;k<count;k++){
      const x=-L*.5+step*(k+.5);
      B.box(step-.088,1.517,.064,x,-1.008,.015,0x867f74,'concrete',{grad:.41});
      B.box(step-.139,.072,.072,x,-.23,.023,0x514f47,'concrete');
      B.box(.093,1.839,.127,x-step*.5+.044,-1.038,.026,rail,'metal');
      B.box(.094,.308,.135,x-step*.5+.044,-.42,.026,edge,'paint');
      for(const dir of [-1,1]){
        B.box(.061,.078,.047,x+dir*(step*.5-.186),-.504,.056,steel,'metal');
        B.box(.125,.052,.047,x+dir*(step*.5-.216),-.743,.069,rail,'metal');
      }
      B.box(.302,.059,.064,x,-.11,.077,0,'glow:ffd9a0:6');
    }
    B.pop();
  };
  face(5.822,1.604,3);
  B.push(0,0,0,-side*Math.PI/2);face(3.19,2.915,2);B.pop();
  D.quad(B.top,side*.035,top-.614,1.679,0,1.397,.195,D.hazard());
  // Reflective edge insets and a recessed cable duct. Keep the deck
  // open for squads passing the corner from the two lower roads.
  B.box(5.36,.013,.091,0,top+.018,1.384,edge,'paint');
  B.box(.082,.014,2.57,-side*2.72,top+.018,0,edge,'paint');
  B.box(4.27,.037,.187,0,top+.015,-1.198,rail,'metal');
  for(let j=-19;j<=19;j++)B.box(.062,.019,.184,j*.108,top+.036,-1.198,steel,'metal');
  for(let j=-2;j<=2;j++)B.box(.113,.018,.323,j*.254,top+.017,1.14,edge,'paint',{ry:.42*side});
  B.pop();

  // Treads are walkable supports. Keep the route over them available to AI.
  const entry=heightAt(28*side,-15.9);
  const count=9,depth=.31,width=4.183,rise=(top-entry)/count;
  hardstand(side*28,-17.33,4.34,3.57);
  B.push(28*side,0,-15.854);
  for(let i=0;i<count;i++){
    const h=entry+(i+1)*rise,z=-depth*(i+.5);
    B.box(width,.612,depth,0,h-.306,z,0x858785,'concrete',{grad:.215});
    solid(W,0,h-.612,z,width,.612,depth,{kind:'stair',noAO:true,apron:true});
    B.box(width,.049,.081,0,h-.022,z+.125,rail,'metal');
    B.box(2.553,.041,.043,0,h-.021,z+.148,i===0||i===8?edge:steel,'paint');
    for(let j=0;j<2;j++)B.box(3.069,.012,.019,0,h+.002,z-.086+j*.077,steel,'metal');
    if(i%3===1)B.box(.488,.033,.032,0,h-.082,z+.153,0,'glow:ffd9a0:6');
    for(const dir of [-1,1]){
      B.box(.314,.035,.107,dir*(width/2-.211),h-.013,z+.111,edge,'paint');
      B.box(.066,.018,depth,dir*(width/2-.474),h-.003,z,0xc8bf9a,'paint');
    }
  }
  B.pop();
  });
}
