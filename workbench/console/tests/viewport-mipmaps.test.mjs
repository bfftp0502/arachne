import test from 'node:test';
import assert from 'node:assert/strict';
import {Mesh,PlaneGeometry} from 'three';
import {createMipPreview,readMipChain} from '../public/viewport-mipmaps.mjs';

const renderer={capabilities:{maxTextureSize:8192}};
function dds(){
  const data=new ArrayBuffer(128+20);
  const h=new Uint32Array(data,0,32);
  h.set([0x20534444,124,0x2100f,2,2,8,0,2]);
  h.set([32,65,0,32,0xff0000,0xff00,255,0xff000000],19);
  new Uint8Array(data,128).set([0,0,255,255]);
  new Uint8Array(data,144).set([255,0,0,255]);
  return data;
}
test('preserves hand-authored colors and rejects truncated levels',()=>{
  const map=readMipChain(dds(),renderer);
  assert.equal(map.generateMipmaps,false);
  assert.deepEqual(map.mipmaps.map(m=>Array.from(m.data.slice(0,3))),[[255,0,0],[0,0,255]]);
  assert.throws(()=>readMipChain(dds().slice(0,-1),renderer));
  map.dispose();
});
test('restores original materials even if drawing fails, and cancels pending loads',async()=>{
  const preview=createMipPreview(),mesh=new Mesh(new PlaneGeometry());
  const original=mesh.material;
  original.name='Body__variant';
  const file={name:'body.dds',size:148,arrayBuffer:async()=>dds()};
  await preview.load([file],[original.name],renderer);
  assert.throws(()=>preview.draw(mesh,()=>{
    assert.equal(mesh.material.map.mipmaps.length,2);
    throw Error('render failed');
  }),/render failed/);
  assert.equal(mesh.material,original);
  const pending=preview.load([file],[original.name],renderer);
  preview.clear();
  assert.equal(await pending,false);
  assert.equal(preview.ready,false);
});
