import * as T from 'three';
const here=name=>new URL(name,import.meta.url).href;
const tl=new T.TextureLoader();
const [rock,normal]=await Promise.all(['road-color.jpg','road-normal.jpg'].map(n=>tl.loadAsync(here(n))));
rock.colorSpace=T.SRGBColorSpace;
for(const t of [rock,normal]){t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(54,54);t.anisotropy=8;}
export function roadMaterial(macro){
 macro.anisotropy=8;
 const m=new T.MeshStandardMaterial({map:macro,normalMap:normal,normalScale:new T.Vector2(.67,.67),roughness:.95});
 m.onBeforeCompile=s=>{
  s.uniforms.gravelDetail={value:rock};s.fragmentShader='uniform sampler2D gravelDetail;\n'+s.fragmentShader;
  s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
   vec3 soil=texture2D(gravelDetail,vMapUv*54.).rgb;
   float aggregate=dot(soil,vec3(.3,.55,.15));
   diffuseColor.rgb *= clamp(.52+2.7*aggregate,.56,1.56);
   float road=smoothstep(.002,.046,diffuseColor.r-diffuseColor.g);
   diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.92,.91,.85)+soil*.06,road);
  `);
 };return m;
}
export function prepare(game,model,shared){
 const small=window.matchMedia('(pointer:coarse)').matches;
 game.floorMesh.receiveShadow=false; // Static silhouettes already baked into the macro albedo.
 game.renderer.shadowMap.enabled=true;game.renderer.shadowMap.type=T.PCFShadowMap;
 game.renderer.shadowMap.autoUpdate=false;game.renderer.shadowMap.needsUpdate=true;
 game.renderer.initTexture(rock);
 // The engine warms a separate fixture scene first. Bake the real light map
 // once on the village's own first render, not on that fixture's cloned light.
 const scene=game.scene;const previous=scene.onBeforeRender;
 scene.onBeforeRender=function(...args){game.renderer.shadowMap.needsUpdate=true;scene.onBeforeRender=previous;previous.apply(this,args);};
 for(const l of game.scene.children){
  if(l.isDirectionalLight){
   l.target.position.set(0,0,-9);game.scene.add(l.target);l.position.set(-35.69,43,-34.37);l.intensity=2.12;l.color.set(0xffdfb9);l.castShadow=true;
   Object.assign(l.shadow.camera,{left:-46,right:46,top:43,bottom:-43,near:1,far:145});l.shadow.camera.updateProjectionMatrix();
   l.shadow.mapSize.setScalar(small?1024:2048);l.shadow.normalBias=.038;l.shadow.bias=-.00014;
  }else if(l.isHemisphereLight){l.intensity=1.10;l.color.set(0xd4e3ff);l.groundColor.set(0xada18c);}
 }
 model.traverse(o=>{
  if(!o.isMesh)return;
  const m=o.material;
  if(!m.name.startsWith('C_'))o.material=shared;
  else if(m.name==='C_TwigSpray'){
   // Alpha cutout with mipmaps, no sorted transparent layers or camera billboards.
   m.transparent=false;m.alphaTest=.37;m.side=T.DoubleSide;m.shadowSide=T.DoubleSide;m.roughness=.98;m.map.anisotropy=4;
  }else if(m.name==='C_Limewash'){m.color.set(0xf4ecdc);m.normalScale.setScalar(.48);}
  else if(m.name==='C_WindowGlass'){m.metalness=.12;m.emissive.set(0x354c52);m.emissiveIntensity=.52;}
  o.castShadow=!/Horizon|dry grass/i.test(o.name);o.receiveShadow=true;
 });
 // A soft horizon gradient supplies the sky reflection and replaces the solid blue cap.
 const dome=new T.Mesh(new T.SphereGeometry(217,24,12),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
  vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 v;void main(){vec3 n=normalize(v);float h=smoothstep(-.02,.82,n.y);float sun=pow(max(dot(n,normalize(vec3(-35.69,43.,-25.37))),0.),18.);gl_FragColor=vec4(mix(vec3(.72,.76,.72),vec3(.22,.44,.65),h)+vec3(.16,.105,.04)*sun,1.);
  #include <colorspace_fragment>
  }`}));
 dome.renderOrder=-1000;game.scene.add(dome);
}
