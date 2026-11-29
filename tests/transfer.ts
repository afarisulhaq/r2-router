import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadRoute, requestEvent, setFetchRaw } from './helpers';
const vite=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'}),db=testDatabase();
try{
  const security=await vite.ssrLoadModule('/src/lib/server/security.ts');
  const route=await loadRoute(vite, '/src/routes/api/connections/[id]/multipart/+server.ts');
  const {transferFile}=await vite.ssrLoadModule('/src/lib/upload.ts');
  const secret='transfer-test-secret-longer-than-32-characters',token=await security.sessionToken(secret, await ensureTestAdmin(db));
  const settings={DB:db,SESSION_SECRET:secret,ENCRYPTION_KEY:secret};
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)').bind('qa','QA','a'.repeat(32),'qa-bucket','',await security.encrypt('dummy',secret),await security.encrypt('dummy-secret',secret),'now').run();
  await ownBuckets(db);
  const uploads = new Map<string, Map<number, {bytes:Uint8Array;etag:string}>>();
  const sent: number[] = [];
  let serial=0,failSecond=true,retryPart=false;
  setFetchRaw(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      const url = new URL(input, 'https://app.local');
      const headers = new Headers(init.headers);
      const body = init.body;
      const size = body instanceof Blob ? body.size : typeof body === 'string' ? Buffer.byteLength(body) : 0;
      headers.set('content-length', String(size));
      const apiRequest = new Request(url, { ...init, headers });
      if (apiRequest.method === 'PUT' && url.searchParams.get('partNumber') === '2' && failSecond) {
        failSecond = false;
        return new Response(JSON.stringify({ message: 'Simulated interrupted upload' }), { status: 400, headers: { 'content-type': 'application/json' } });
      }
      try {
        return await route[apiRequest.method as keyof typeof route](requestEvent({ request: apiRequest, url, params: { id: 'qa' }, platform: { env: settings }, cookies: { get: () => token } }));
      } catch (cause: unknown) {
        const status = typeof cause === 'object' && cause !== null && 'status' in cause && typeof cause.status === 'number' ? cause.status : 500;
        const message = typeof cause === 'object' && cause !== null && 'body' in cause && typeof cause.body === 'object' && cause.body !== null && 'message' in cause.body && typeof cause.body.message === 'string' ? cause.body.message : 'Failure';
        return new Response(JSON.stringify({ message }), { status, headers: { 'content-type': 'application/json' } });
      }
    }
    const upstreamRequest = input instanceof Request ? input : new Request(input, init);
    const upstreamUrl = new URL(upstreamRequest.url);
    const uploadId = upstreamUrl.searchParams.get('uploadId');
    if (upstreamRequest.method === 'POST' && upstreamUrl.searchParams.has('uploads')) {
      const id = 'upload-' + serial++;
      uploads.set(id, new Map());
      return new Response('<InitiateMultipartUploadResult><UploadId>' + id + '</UploadId></InitiateMultipartUploadResult>');
    }
    if (!uploadId) return new Response('', { status: 404 });
    const parts = uploads.get(uploadId);
    if (!parts) return new Response('', { status: 404 });
    if (upstreamRequest.method === 'PUT') {
      const number = Number(upstreamUrl.searchParams.get('partNumber'));
      sent.push(number);
      if (retryPart) { retryPart = false; return new Response('', { status: 503 }); }
      const bytes = new Uint8Array(await upstreamRequest.arrayBuffer());
      const etag = '"' + createHash('md5').update(bytes).digest('hex') + '"';
      parts.set(number, { bytes, etag });
      return new Response(null, { headers: { etag } });
    }
    if (upstreamRequest.method === 'GET') return new Response('<ListPartsResult><IsTruncated>false</IsTruncated>' + [...parts].map(([number, part]) => '<Part><PartNumber>' + number + '</PartNumber><ETag>' + part.etag + '</ETag><Size>' + part.bytes.length + '</Size></Part>').join('') + '</ListPartsResult>');
    if (upstreamRequest.method === 'POST') return new Response('<CompleteMultipartUploadResult/>');
    if (upstreamRequest.method === 'DELETE') { uploads.delete(uploadId); return new Response(null, { status: 204 }); }
    throw new Error('Unexpected request');
  });
  const file=new File([new Uint8Array(8*1024*1024),new Uint8Array([1,2,3])],'test.bin');
  const phases: {phase:string;percent?:number}[]=[];
  const options={connectionId:'qa',key:'test.bin',file,signal:new AbortController().signal,progress:(value:{phase:string;percent?:number})=>phases.push(value)};
  await assert.rejects(()=>transferFile(options),/Simulated interrupted upload/);
  const pending=await db.prepare("SELECT id FROM upload_sessions WHERE status='uploading'").first<{id:string}>();
  assert.ok(pending);
  const changed=new File([new Uint8Array(8*1024*1024).fill(1),new Uint8Array([1,2,3])],'test.bin');
  await assert.rejects(()=>transferFile({...options,file:changed,resumeId:pending.id}),/Isi file berbeda/);
  const before=sent.filter(number=>number===1).length;
  await transferFile({...options,resumeId:pending.id});
  assert.equal(sent.filter(number=>number===1).length,before);
  assert.equal((await db.prepare('SELECT status FROM upload_sessions WHERE id=?').bind(pending.id).first<{status:string}>())?.status,'completed');
  assert.ok(phases.some(value=>value.phase.includes('Memeriksa bagian')));
  retryPart=true;
  await transferFile({...options,key:'small.bin',file:new File(['retry'],'small.bin')});
  const preCancelled = new AbortController();
  preCancelled.abort();
  await assert.rejects(async () => await transferFile({...options,key:'never-started.bin',signal:preCancelled.signal}), /dibatalkan/);
  assert.equal(await db.prepare("SELECT status FROM upload_sessions WHERE object_key='never-started.bin'").first(), null);
  const cancel = new AbortController();
  await assert.rejects(async () => await transferFile({
    ...options, key: 'cancel.bin', signal: cancel.signal,
    progress: ({ phase }: { phase: string }) => { if (phase.startsWith('Mengunggah bagian')) cancel.abort(); }
  }), /dibatalkan/);
  assert.equal((await db.prepare("SELECT status FROM upload_sessions WHERE object_key='cancel.bin'").first<{status:string}>())?.status,'aborted');
  console.log('Passed: client resume with SHA-256 verification, changed-file rejection, bounded part retry, progress, and cancellation cleanup.');
}finally{db.close();await vite.close();}
