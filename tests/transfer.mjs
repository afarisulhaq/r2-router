import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';
import { testDatabase } from './db.mjs';
const vite=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'}),db=testDatabase();
try{
  const security=await vite.ssrLoadModule('/src/lib/server/security.ts');
  const route=await vite.ssrLoadModule('/src/routes/api/connections/[id]/multipart/+server.ts');
  const {transferFile}=await vite.ssrLoadModule('/src/lib/upload.ts');
  const secret='transfer-test-secret-longer-than-32-characters',token=await security.sessionToken(secret);
  const settings={DB:db,SESSION_SECRET:secret,ENCRYPTION_KEY:secret};
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)').bind('qa','QA','a'.repeat(32),'qa-bucket','',await security.encrypt('dummy',secret),await security.encrypt('dummy-secret',secret),'now').run();
  const uploads=new Map(),sent=[];let serial=0,failSecond=true,retryPart=false;
  globalThis.fetch=async(input,init={})=>{
    if(typeof input==='string'&&input.startsWith('/api/')){
      const url=new URL(input,'https://app.local'),headers=new Headers(init.headers);
      const size=init.body instanceof Blob?init.body.size:typeof init.body==='string'?Buffer.byteLength(init.body):0;
      headers.set('content-length',String(size));
      const request=new Request(url,{...init,headers});
      if(request.method==='PUT'&&url.searchParams.get('partNumber')==='2'&&failSecond){failSecond=false;return new Response(JSON.stringify({message:'Simulated interrupted upload'}),{status:400,headers:{'content-type':'application/json'}});}
      try{return await route[request.method]({request,url,params:{id:'qa'},platform:{env:settings},cookies:{get:()=>token}});}catch(e){return new Response(JSON.stringify({message:e.body?.message||'Failure'}),{status:e.status||500,headers:{'content-type':'application/json'}});}
    }
    const request=input,url=new URL(request.url),id=url.searchParams.get('uploadId');
    if(request.method==='POST'&&url.searchParams.has('uploads')){const id='upload-'+serial++;uploads.set(id,new Map());return new Response('<InitiateMultipartUploadResult><UploadId>'+id+'</UploadId></InitiateMultipartUploadResult>');}
    const parts=uploads.get(id);if(!parts)return new Response('',{status:404});
    if(request.method==='PUT'){
      const number=Number(url.searchParams.get('partNumber'));sent.push(number);
      if(retryPart){retryPart=false;return new Response('',{status:503});}
      const bytes=new Uint8Array(await request.arrayBuffer()),etag='"'+createHash('md5').update(bytes).digest('hex')+'"';parts.set(number,{bytes,etag});return new Response(null,{headers:{etag}});
    }
    if(request.method==='GET')return new Response('<ListPartsResult><IsTruncated>false</IsTruncated>'+[...parts].map(([number,part])=>'<Part><PartNumber>'+number+'</PartNumber><ETag>'+part.etag+'</ETag><Size>'+part.bytes.length+'</Size></Part>').join('')+'</ListPartsResult>');
    if(request.method==='POST')return new Response('<CompleteMultipartUploadResult/>');
    if(request.method==='DELETE'){uploads.delete(id);return new Response(null,{status:204});}
    throw Error('Unexpected request');
  };
  const file=new File([new Uint8Array(8*1024*1024),new Uint8Array([1,2,3])],'test.bin');
  const phases=[],options={connectionId:'qa',key:'test.bin',file,signal:new AbortController().signal,progress:value=>phases.push(value)};
  await assert.rejects(()=>transferFile(options),/Simulated interrupted upload/);
  const pending=await db.prepare("SELECT id FROM upload_sessions WHERE status='uploading'").first();
  assert.ok(pending);
  const changed=new File([new Uint8Array(8*1024*1024).fill(1),new Uint8Array([1,2,3])],'test.bin');
  await assert.rejects(()=>transferFile({...options,file:changed,resumeId:pending.id}),/Isi file berbeda/);
  const before=sent.filter(number=>number===1).length;
  await transferFile({...options,resumeId:pending.id});
  assert.equal(sent.filter(number=>number===1).length,before);
  assert.equal((await db.prepare('SELECT status FROM upload_sessions WHERE id=?').bind(pending.id).first()).status,'completed');
  assert.ok(phases.some(value=>value.phase.includes('Memeriksa bagian')));
  retryPart=true;
  await transferFile({...options,key:'small.bin',file:new File(['retry'],'small.bin')});
  const preCancelled = new AbortController();
  preCancelled.abort();
  await assert.rejects(() => transferFile({...options,key:'never-started.bin',signal:preCancelled.signal}), /dibatalkan/);
  assert.equal(await db.prepare("SELECT status FROM upload_sessions WHERE object_key='never-started.bin'").first(), null);
  const cancel = new AbortController();
  await assert.rejects(() => transferFile({
    ...options, key: 'cancel.bin', signal: cancel.signal,
    progress: ({ phase }) => { if (phase.startsWith('Mengunggah bagian')) cancel.abort(); }
  }), /dibatalkan/);
  assert.equal((await db.prepare("SELECT status FROM upload_sessions WHERE object_key='cancel.bin'").first()).status,'aborted');
  console.log('Passed: client resume with SHA-256 verification, changed-file rejection, bounded part retry, progress, and cancellation cleanup.');
}finally{db.close();await vite.close();}
