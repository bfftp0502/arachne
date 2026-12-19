import * as THREE from 'three';
import {DDSLoader} from 'three/addons/loaders/DDSLoader.js';

const key=name=>name.toLowerCase().split('__')[0];
const MiB=1024**2;

export function readMipChain(buffer,renderer){
  if(buffer.byteLength<128)throw Error('DDS 文件头不完整');
  const h=new Uint32Array(buffer,0,32),w=h[4],height=h[3],levels=Math.max(1,h[7]);
  if(h[0]!==0x20534444||h[1]!==124||h[19]!==32||h[28]||!w||!height||
     Math.max(w,height)>Math.min(8192,renderer.capabilities.maxTextureSize)||
     levels>1+Math.floor(Math.log2(Math.max(w,height))))throw Error('需要有效的 2D DDS，最大 8K');
  const format=h[21];
  if(format){
    if(![0x31545844,0x33545844,0x35545844].includes(format)||
       !renderer.extensions.has('WEBGL_compressed_texture_s3tc'))throw Error('需要支持 S3TC 的显卡及 DXT1/3/5 贴图');
  }else if(h[22]!==32||h[23]!==0xff0000||h[24]!==0xff00||h[25]!==255)throw Error('需要 BGRA8 或 DXT1/3/5 DDS');
  let bytes=128;
  for(let i=0;i<levels;i++){
    const x=Math.max(1,w>>i),y=Math.max(1,height>>i);
    if(format&&((x>4&&x%4)||(y>4&&y%4)))throw Error('DXT 层级尺寸不支持');
    bytes+=format?Math.ceil(x/4)*Math.ceil(y/4)*(format===0x31545844?8:16):x*y*4;
  }
  if(bytes>buffer.byteLength)throw Error('DDS 层级数据不完整');
  const d=new DDSLoader().parse(buffer,true);
  if(d.mipmaps.length!==levels)throw Error('DDS 层数与文件头不一致');
  const texture=new THREE.CompressedTexture(d.mipmaps,w,height,d.format);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.generateMipmaps=false;
  texture.minFilter=levels>1?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Resources are local to one viewport. Only the draw call sees the overrides.
export function createMipPreview(){
  let resources=new Map(),generation=0;
  const release=items=>{for(const material of items.values()){material.map.dispose();material.dispose();}items.clear();};
  const clear=()=>{generation++;release(resources);};
  async function load(files,names,renderer){
    const ticket=++generation,next=new Map(),slots=new Set([...names].map(key));
    let total=0;
    try{
      for(const file of files){
        const id=key(file.name.replace(/\.dds$/i,''));
        if(!slots.has(id)||!file.name.toLowerCase().endsWith('.dds'))continue;
        if(next.has(id))throw Error('重复的 DDS 材质名 '+id);
        total+=file.size;
        if(total>512*MiB)throw Error('一次最多载入 512 MiB');
        const data=await file.arrayBuffer();
        if(ticket!==generation)return false;
        const map=readMipChain(data,renderer);
        next.set(id,new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,toneMapped:false}));
      }
      if(!next.size)throw Error('DDS 文件名需匹配材质名，例如 '+[...slots].slice(0,3).join('、'));
      release(resources);resources=next;
      return true;
    }finally{if(next!==resources)release(next);}
  }
  function draw(root,render){
    const saved=[];
    try{
      root.traverseVisible(object=>{
        if(!object.isMesh||!object.geometry?.attributes.uv||object.userData.meshPaintPreview)return;
        const original=object.material,source=object.userData.original||object;
        const slots=source.userData.viewportOriginalMaterials||[original].flat();
        const replace=(material,i)=>{
          const ref=slots[i]||material;
          return resources.get(key(ref.userData.sourceMaterial||ref.name))||material;
        };
        saved.push([object,original]);
        object.material=Array.isArray(original)?original.map(replace):replace(original,0);
      });
      render();
    }finally{for(const [object,material] of saved)object.material=material;}
  }
  return {load,clear,draw,get ready(){return resources.size>0;}};
}
