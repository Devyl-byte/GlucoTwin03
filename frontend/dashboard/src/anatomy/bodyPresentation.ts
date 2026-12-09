import * as THREE from 'three';
import {gsap} from 'gsap';
import type {BodyGlow} from './visualStates';

// Shared asset coordinates: keep the neck, torso, arms and thighs down to the knees.
export const BODY_BOTTOM=.35;
export const BODY_TOP=1.53;
export const BODY_CENTER=(BODY_BOTTOM+BODY_TOP)/2;

/** Trim triangles at the two planes, rather than hiding parts with the camera. */
export function cropBodyShell(source:THREE.BufferGeometry, top = BODY_TOP):THREE.BufferGeometry {
  const pos = source.getAttribute('position');
  const index = source.index;
  const fields = Object.entries(source.attributes).map(([name, attribute]) => ({
    name, attribute, values: [] as number[]
  }));
  const remap = new Int32Array(pos.count).fill(-1);
  const triangles: number[] = [];
  let count = 0;
  function original(id: number) {
    if (remap[id] >= 0) return remap[id];
    for (const {attribute, values} of fields) {
      for (let k = 0; k < attribute.itemSize; k++) values.push(attribute.getComponent(id,k));
    }
    return remap[id] = count++;
  }
  // Only triangles crossing a crop plane need new vertices. Interior faces
  // reuse the atlas indices, including across the four shell rendering passes.
  type Corner = { y: number; sourceId?: number; attributes: number[][] };
  function corner(id: number): Corner {
    return { y: pos.getY(id), sourceId: id, attributes: fields.map(({attribute}) =>
      Array.from({length: attribute.itemSize}, (_,k) => attribute.getComponent(id,k))) };
  }
  function clip(polygon: Corner[], height: number, above: boolean) {
    const clipped: Corner[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i+1) % polygon.length];
      const keepA = above ? a.y >= height : a.y <= height;
      const keepB = above ? b.y >= height : b.y <= height;
      if (keepA) clipped.push(a);
      if (keepA !== keepB) {
        const t = (height-a.y)/(b.y-a.y);
        clipped.push({y: height, attributes: a.attributes.map((v,k) =>
          v.map((value,j) => value + t*(b.attributes[k][j]-value)))});
      }
    }
    return clipped;
  }
  for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
    const a = index ? index.getX(i) : i, b = index ? index.getX(i+1) : i+1, c = index ? index.getX(i+2) : i+2;
    const lo = Math.min(pos.getY(a),pos.getY(b),pos.getY(c)), hi = Math.max(pos.getY(a),pos.getY(b),pos.getY(c));
    if (hi < BODY_BOTTOM || lo > top) continue;
    if (lo >= BODY_BOTTOM && hi <= top) {
      triangles.push(original(a),original(b),original(c));
      continue;
    }
    const polygon = clip(clip([corner(a),corner(b),corner(c)],BODY_BOTTOM,true),top,false);
    if (polygon.length < 3) continue;
    const vertices = polygon.map(v => {
      if (v.sourceId !== undefined) return original(v.sourceId);
      fields.forEach(({values},k) => values.push(...v.attributes[k]));
      return count++;
    });
    for (let j = 1; j+1 < vertices.length; j++) triangles.push(vertices[0],vertices[j],vertices[j+1]);
  }
  const geometry = new THREE.BufferGeometry();
  for (const {name, attribute, values} of fields) {
    geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,attribute.itemSize));
  }
  geometry.setIndex(triangles);
  geometry.normalizeNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Soft, layered silhouette light. No organ material is ever touched. */
export function createBodyAura(meshes:THREE.Mesh[],invalidate:()=>void, gain=1) {
  const uniforms={glowColor:{value:new THREE.Color('#629cf5')},strength:{value:0}};
  const material=new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,depthTest:true,blending:THREE.AdditiveBlending,
    vertexShader:`uniform float expansion; varying vec3 vNormal; varying vec3 vView;
      void main(){vec3 p=position+normal*expansion; vec4 mv=modelViewMatrix*vec4(p,1.0);
        vNormal=normalize(normalMatrix*normal);vView=-mv.xyz;gl_Position=projectionMatrix*mv;}`,
    fragmentShader:`uniform vec3 glowColor;uniform float strength;uniform float softness;
      varying vec3 vNormal;varying vec3 vView;
      void main(){float edge=pow(1.0-abs(dot(normalize(vNormal),normalize(vView))),2.3);
        gl_FragColor=vec4(glowColor,(0.035+edge*0.65)*strength*softness);}`,
  });
  const layers:THREE.ShaderMaterial[]=[];
  for(const mesh of meshes)for(const [expansion,softness] of [[.002,.7],[.012,.35],[.026,.15]]) {
    const layer=material.clone();
    layer.uniforms={...uniforms,expansion:{value:expansion},softness:{value:softness}};
    const aura=new THREE.Mesh(mesh.geometry,layer);
    aura.name='body_glow_layer';aura.position.copy(mesh.position);aura.rotation.copy(mesh.rotation);aura.scale.copy(mesh.scale);
    aura.renderOrder=5;mesh.parent!.add(aura);layers.push(layer);
  }
  material.dispose();
  let tween:gsap.core.Timeline|undefined,key='';
  return {
    set(state:BodyGlow,shown:boolean,reduced:boolean) {
      const next=`${shown}-${state.tone}-${state.color}`;if(next===key)return;key=next;tween?.kill();
      const color=new THREE.Color(state.color);
      tween=gsap.timeline({defaults:{duration:reduced?0:.5,ease:'power2.inOut'},onUpdate:invalidate});
      tween.to(uniforms.glowColor.value,{r:color.r,g:color.g,b:color.b},0)
        .to(uniforms.strength,{value:shown?state.intensity*gain:0},0);
      invalidate();
    },
    finish(){tween?.progress(1);},
    dispose(){tween?.kill();layers.forEach(layer=>layer.dispose());},
  };
}
