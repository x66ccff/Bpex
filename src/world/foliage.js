// Only a sight test. Shots, sound and movement can pass through leaves.
// The 45 oriented leaf cards of each species share a small opacity map.
const crowns=[];
export function foliage(texture){
  crowns.length=0;
  const image=texture.image,n=image.width,step=n/32;
  const rgba=image.getContext('2d').getImageData(0,0,n,n).data;
  const opacity=new Float32Array(1024);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)
    opacity[(y/step|0)*32+(x/step|0)]+=rgba[(y*n+x)*4+3]/(255*step*step);
  return opacity;
}
export function species(geo,opacity){
  const p=geo.attributes.position,cards=[];
  for(let i=0;i<p.count;i+=4){
    const a=p.getX(i),b=p.getY(i),c=p.getZ(i);
    const u=p.getX(i+1)-a,v=p.getY(i+1)-b,w=p.getZ(i+1)-c;
    const h=p.getX(i+2)-a,j=p.getY(i+2)-b,k=p.getZ(i+2)-c;
    const l=32/(u*u+v*v+w*w),r=32/(h*h+j*j+k*k);
    cards.push({limb:1<<Math.floor(i/36),a,b,c,u:u*l,v:v*l,w:w*l,h:h*r,j:j*r,k:k*r,x:v*k-w*j,y:w*h-u*k,z:u*j-v*h});
  }
  return {cards,opacity,sphere:geo.boundingSphere};
}

export function locate(tree,matrix){
  const p=tree.crown;
  if(!p)return;
  if(!tree.sight){
    tree.sight={shape:p,bound:p.sphere.clone(),view:matrix.clone()};
    crowns.push(tree.sight);
  }
  tree.sight.bound.copy(p.sphere).applyMatrix4(matrix);
  tree.sight.view.copy(matrix).invert();
}

export function unplant(tree){
  const i=crowns.indexOf(tree.sight);
  if(i>=0)crowns.splice(i,1);
}

function through({shape,view,cut},ax,ay,az,x,y,z,len){
  const m=view.elements;
  const a=m[0]*ax+m[4]*ay+m[8]*az+m[12],b=m[1]*ax+m[5]*ay+m[9]*az+m[13],c=m[2]*ax+m[6]*ay+m[10]*az+m[14];
  const dx=m[0]*x+m[4]*y+m[8]*z,dy=m[1]*x+m[5]*y+m[9]*z,dz=m[2]*x+m[6]*y+m[10]*z;
  let light=1;
  for(const card of shape.cards){
    if(cut&card.limb)continue;
    const d=card.x*dx+card.y*dy+card.z*dz;
    if(Math.abs(d)<.0001)continue;
    const X=a-card.a,Y=b-card.b,Z=c-card.c,t=-(X*card.x+Y*card.y+Z*card.z)/d;
    if(t<=0||t>=1)continue;
    const l=X+t*dx,h=Y+t*dy,r=Z+t*dz;
    const u=l*card.u+h*card.v+r*card.w;
    if(u<0||u>=32)continue;
    const v=l*card.h+h*card.j+r*card.k;
    if(v<0||v>=32)continue;
    // Match the thinning of leaves around the camera in windPatch.
    const fade=Math.min(1,Math.max(0,t*len-2.64)*.91);
    light*=1-fade*shape.opacity[(v|0)*32+(u|0)];
    if(light<.02)return 0;
  }
  return light;
}

// Check head, chest and either shoulder through the actual canopy.
// Existing contacts can follow a slightly less exposed silhouette.
export function concealed(ax,ay,az,bx,by,bz,tracking=false){
  const x=bx-ax,y=by-ay,z=bz-az,d=x*x+y*y+z*z;
  if(d<9)return false;
  const len=Math.sqrt(d),dx=z*.16/len,dz=-x*.16/len;
  let body=1,right=1,left=1,low=1,high=1;
  for(const tree of crowns){
    const {center,radius}=tree.bound;
    const a=center.x-ax,b=center.y-ay,c=center.z-az,r=radius+.34;
    const t=Math.max(0,Math.min(1,(x*a+y*b+z*c)/d));
    const h=b-y*t;
    if(h*h>r*r||h*h+(a-t*x)**2+(c-t*z)**2>r*r)continue;
    body*=through(tree,ax,ay,az,x,y,z,len);
    high*=through(tree,ax+dx*.34,ay-.13,az+dz*.34,x+dx*.66,y+.39,z+dz*.66,len);
    low*=through(tree,ax-dx*.34,ay+.061,az-dz*.34,x-dx*.66,y-.321,z-dz*.66,len);
    left*=through(tree,ax-dx*.34,ay-.08,az-dz*.34,x-dx*.66,y+.24,z-dz*.66,len);
    right*=through(tree,ax+dx*.34,ay,az+dz*.34,x+dx*.66,y-.14,z+dz*.66,len);
    if(body+high+low+left+right<(tracking?1.29:1.68))return true;
  }
  return false;
}
