import * as T from 'three';
import {roadMaterial,prepare} from './look.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Game as Waves} from '../balance-live/wave-game.js';
const file=n=>new URL(n,import.meta.url).href;
const [asset,ground,grain,rects]=await Promise.all([new GLTFLoader().loadAsync(file('village.glb')),new T.TextureLoader().loadAsync(file('ground.jpg')),new T.TextureLoader().loadAsync(file('grain.jpg')),fetch(file('footprints.json')).then(r=>r.json())]);
for(const t of [ground,grain])t.colorSpace=T.SRGBColorSpace;
grain.wrapS=grain.wrapT=T.RepeatWrapping;
function push(p,r,rect){
 const [x,z,w,d]=rect;const dx=p.x-x,dz=p.z-z,ax=Math.abs(dx)-w/2,az=Math.abs(dz)-d/2;
 if(ax>=r||az>=r)return;
 if(ax>0&&az>0){const dist=Math.hypot(ax,az);if(dist<r){p.x+=Math.sign(dx)*(r-dist)*ax/dist;p.z+=Math.sign(dz)*(r-dist)*az/dist;}return;}
 if(ax>az)p.x+=(Math.sign(dx)||1)*(r-ax);else p.z+=(Math.sign(dz)||1)*(r-az);
}
export class Game extends Waves{
 _initScene(){super._initScene();
  for(const {sprite} of this.clouds??[]){sprite.material.opacity=.13;}
  for(const s of this.scene.children)if(s.isSprite&&s.position.y===90){s.position.set(-90,108,-65);s.material.opacity=.32;}
 }
 _initNatureScene(){
  this.school=null;this.playHX=this.playHZ=65;this.destructibles=[];this.colliders=[];this._outerTreeEntries=[];this._staticPropRoots=[];
  this.camera.position.set(0,1.7,17);
  this.scene.background=new T.Color(0xb2c5cc);this.scene.fog=new T.Fog(0xb9c6c5,48,150);
  for(const l of this.scene.children){if(l.isDirectionalLight){l.color.set(0xffe6c3);l.intensity=1.65;l.position.set(31,48,23);}if(l.isHemisphereLight){l.color.set(0xd6e7f5);l.groundColor.set(0xb7a88e);l.intensity=1.6;}}
  this.floorMesh=new T.Mesh(new T.PlaneGeometry(130,130),roadMaterial(ground));this.floorMesh.rotation.x=-Math.PI/2;this.scene.add(this.floorMesh);
  const outer=new T.Mesh(new T.PlaneGeometry(330,330),new T.MeshLambertMaterial({color:0x909468}));outer.rotation.x=-Math.PI/2;outer.position.y=-.04;this.scene.add(outer);
  this.cratesGroup=new T.Group();this.wallsGroup=new T.Group();this.scene.add(this.cratesGroup,this.wallsGroup);
  const village=asset.scene.clone(true),shared=new T.MeshLambertMaterial({vertexColors:true,map:grain,side:T.DoubleSide});
  prepare(this,village,shared);this.wallsGroup.add(village);
  const near=[];village.traverse(o=>{if(o.name.endsWith('_Near'))near.push(o);});
  for(const mesh of near){
   const far=village.getObjectByName(mesh.name.replace('_Near','_Far'));if(!far)continue;
   const parent=mesh.parent;const center=new T.Box3().setFromObject(mesh).getCenter(new T.Vector3());
   const lod=new T.LOD();parent.add(lod);lod.position.copy(center);
   for(const [part,distance] of [[mesh,0],[far,42]]){part.position.sub(center);lod.addLevel(part,distance,.08);}
  }
  const boundaryMat=new T.MeshLambertMaterial({color:0x757c63});
  const side=(w,d,x,z)=>{const wall=new T.Mesh(new T.BoxGeometry(w,1.25,d),boundaryMat);wall.position.set(x,.625,z);const trim=new T.Object3D();this.wallsGroup.add(wall);return {wall,trim};};
  this.natureWalls={north:side(132,.6,0,-65),south:side(132,.6,0,65),east:side(.6,132,65,0),west:side(.6,132,-65,0)};
  this.villageRects=rects;
 }
 _updatePlaying(dt){super._updatePlaying(dt);if(this.state!=='PLAYING')return;
  for(const rect of rects){push(this.camera.position,.8,rect);for(const e of this.enemies)if(e.tier<4)push(e.group.position,e.radius*.6,rect);}
 }
 _spawnPickup(type){const n=this.pickups.length;super._spawnPickup(type);if(this.pickups.length<=n)return;
  const p=this.pickups[this.pickups.length-1].group.position;
  for(const r of rects)push(p,2,r);
 }
}
