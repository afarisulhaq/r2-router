import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createServer } from 'vite';
import { S3Client, CopyObjectCommand, PutObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, DeleteObjectCommand, DeleteObjectsCommand, ListBucketsCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, ListPartsCommand } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { testDatabase } from './db';
import { ensureTestAdmin, grantBucket, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, errorStatus, isHttpError, setFetchMock, responseJson } from './helpers';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const keys = await loadRoute(vite, '/src/routes/api/connections/[id]/keys/+server.ts');
  const gateway = await loadRoute(vite, '/src/routes/s3/[...path]/+server.ts');
  const secret='s3-test-secret-longer-than-32-characters';
  const settings={DB:db,drizzle:db.drizzle,schema:db.schema,dialect:db.dialect,ENCRYPTION_KEY:secret,SESSION_SECRET:secret};
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)').bind('virtual-bucket','QA','a'.repeat(32),'physical-bucket','',await security.encrypt('upstream',secret),await security.encrypt('upstream-secret',secret),'2026-01-01T00:00:00Z').run();
  await ownBuckets(db);
  const token=await security.sessionToken(secret, await ensureTestAdmin(db));
  const keyEvent=requestEvent({platform:{env:settings},params:{id:'virtual-bucket'},cookies:{get:()=>token},url:new URL('https://gateway.local/api/connections/virtual-bucket/keys'),request:new Request('https://gateway.local/',{method:'POST',body:JSON.stringify({name:'SDK test',permission:'write'})})});
  const credentials=await responseJson<{accessKeyId:string;secretAccessKey:string}>(await keys.POST(keyEvent));
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind('virtual-account-b', 'QA account B', 'b'.repeat(32), 'physical-bucket', '', await security.encrypt('upstream-b',secret), await security.encrypt('upstream-b-secret',secret), '2026-01-01T00:00:00Z').run();
  await ownBuckets(db);
  const secondCredentials = await responseJson<{accessKeyId:string;secretAccessKey:string}>(await keys.POST(requestEvent({ ...keyEvent, params: { id: 'virtual-account-b' }, request: new Request('https://gateway.local/', { method: 'POST', body: JSON.stringify({ name: 'SDK account B', permission: 'write' }) }) })));
  const accounts = new Map(), uploads = new Map();let upstreamCalls=0,uploadCounter=0;
  setFetchMock(async request=>{
    upstreamCalls++;
    const url=new URL(request.url),key=decodeURIComponent(url.pathname.slice('/physical-bucket/'.length));
    const account = url.hostname.split('.')[0];
    const upstreamAccess = account === 'b'.repeat(32) ? 'upstream-b' : 'upstream';
    assert.ok(request.headers.get('authorization')?.includes('Credential=' + upstreamAccess + '/'));
    if (!accounts.has(account)) accounts.set(account, new Map());
    const objects = accounts.get(account);
    if(request.method==='POST'&&url.searchParams.has('uploads')){const id='sdk-upload-'+uploadCounter++;uploads.set(id,{key,parts:new Map()});return new Response('<InitiateMultipartUploadResult><UploadId>'+id+'</UploadId></InitiateMultipartUploadResult>');}
    if(url.searchParams.has('uploadId')){
      const id=url.searchParams.get('uploadId'),upload=uploads.get(id);if(!upload)return new Response('',{status:404});
      if(request.method==='PUT'){const value=new Uint8Array(await request.arrayBuffer()),etag='"'+createHash('md5').update(value).digest('hex')+'"';upload.parts.set(Number(url.searchParams.get('partNumber')),{value,etag});return new Response(null,{headers:{etag}});}
      if(request.method==='GET')return new Response('<ListPartsResult><IsTruncated>false</IsTruncated>'+[...upload.parts].map(([number,part])=>'<Part><PartNumber>'+number+'</PartNumber><ETag>'+part.etag+'</ETag><Size>'+part.value.length+'</Size></Part>').join('')+'</ListPartsResult>');
      if(request.method==='POST'){const xml=await request.text();if(objects.has(key))return new Response('',{status:412});const numbers=[...xml.matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map(value=>Number(value[1]));objects.set(key,Buffer.concat(numbers.map(number=>Buffer.from(upload.parts.get(number).value))));uploads.delete(id);return new Response('<CompleteMultipartUploadResult><Bucket>physical-bucket</Bucket><Key>'+key+'</Key><ETag>"complete"</ETag></CompleteMultipartUploadResult>');}
      if(request.method==='DELETE'){uploads.delete(id);return new Response(null,{status:204});}
    }
    if (request.method === 'PUT' && request.headers.has('x-amz-copy-source')) {
      const copySource = request.headers.get('x-amz-copy-source');
      assert.ok(copySource);
      const source = decodeURIComponent(copySource.slice('/physical-bucket/'.length));
      if (!objects.has(source) || objects.has(key)) return new Response('', { status: 412 });
      assert.equal(request.headers.get('cf-copy-destination-if-none-match'), '*');
      objects.set(key, objects.get(source));
      return new Response('<CopyObjectResult><ETag>"copied"</ETag></CopyObjectResult>');
    }
    if(request.method==='PUT') {if(objects.has(key))return new Response('',{status:412});objects.set(key,new Uint8Array(await request.arrayBuffer()));return new Response(null,{headers:{etag:'"0123456789abcdef0123456789abcdef"'}});}
    if(request.method==='DELETE'){objects.delete(key);return new Response(null,{status:204});}
    if(url.searchParams.has('list-type'))return new Response('<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>physical-bucket</Name><IsTruncated>false</IsTruncated>'+[...objects].map(([key,value])=>'<Contents><Key>'+key.replaceAll('&','&amp;')+'</Key><Size>'+value.length+'</Size><ETag>&quot;0123456789abcdef0123456789abcdef&quot;</ETag><LastModified>2026-01-01T00:00:00Z</LastModified></Contents>').join('')+'</ListBucketResult>',{headers:{'content-type':'application/xml'}});
    const value=objects.get(key);if(!value)return new Response('',{status:404});
    return new Response(request.method==='HEAD'?null:value,{headers:{'content-type':'application/octet-stream','content-length':String(value.length),etag:'"0123456789abcdef0123456789abcdef"'}});
  });
  const route=async (request: Request) => gateway[request.method as keyof typeof gateway](requestEvent({request,url:new URL(request.url),platform:{env:settings},params:{path:new URL(request.url).pathname.slice(4)},cookies:{get:()=>undefined}}));
  const handler={handle:async (request: { protocol: string; hostname: string; path: string; query?: Record<string, string | string[] | undefined>; method: string; headers: HeadersInit; body?: BodyInit | null })=>{
    const url=new URL(request.protocol+'//'+request.hostname+request.path);
    for(const [key,value] of Object.entries(request.query||{}))for(const entry of Array.isArray(value)?value:[value])if(entry !== undefined)url.searchParams.append(key,entry);
    const response=await route(new Request(url,{method:request.method,headers:request.headers,body:request.body}));
    return {response:{statusCode:response.status,headers:Object.fromEntries(response.headers),body:response.body?Readable.from([Buffer.from(await response.arrayBuffer())]):Readable.from([])}};
  }};
  const sdk=new S3Client({endpoint:'https://gateway.local/s3',region:'auto',forcePathStyle:true,credentials:{accessKeyId:credentials.accessKeyId,secretAccessKey:credentials.secretAccessKey},requestHandler:handler,requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',maxAttempts:1});
  await sdk.send(new PutObjectCommand({Bucket:'virtual-bucket',Key:'folder/hello + test.txt',Body:Buffer.from('hello gateway')}));
  const object=await sdk.send(new GetObjectCommand({Bucket:'virtual-bucket',Key:'folder/hello + test.txt'}));
  assert.ok(object.Body); assert.equal(await object.Body.transformToString(),'hello gateway');
  assert.equal((await sdk.send(new HeadObjectCommand({Bucket:'virtual-bucket',Key:'folder/hello + test.txt'}))).ContentLength,13);
  const listing=await sdk.send(new ListObjectsV2Command({Bucket:'virtual-bucket'}));assert.equal(listing.Contents?.length,1);assert.equal(listing.Name,'virtual-bucket');
  assert.equal((await sdk.send(new ListBucketsCommand({}))).Buckets?.[0]?.Name,'virtual-bucket');
  const secondSdk = new S3Client({ endpoint:'https://gateway.local/s3', region:'auto', forcePathStyle:true,
    credentials: { accessKeyId: secondCredentials.accessKeyId, secretAccessKey: secondCredentials.secretAccessKey },
    requestHandler: handler, requestChecksumCalculation:'WHEN_REQUIRED', responseChecksumValidation:'WHEN_REQUIRED', maxAttempts:1 });
  const sameKey = 'folder/hello + test.txt';
  await secondSdk.send(new PutObjectCommand({ Bucket:'virtual-account-b', Key:sameKey, Body:Buffer.from('second account') }));
  const fromSecond = await secondSdk.send(new GetObjectCommand({ Bucket:'virtual-account-b', Key:sameKey }));
  assert.ok(fromSecond.Body); assert.equal(await fromSecond.Body.transformToString(), 'second account');
  const fromFirst = await sdk.send(new GetObjectCommand({ Bucket:'virtual-bucket', Key:sameKey }));
  assert.ok(fromFirst.Body); assert.equal(await fromFirst.Body.transformToString(), 'hello gateway');
  await assert.rejects(async () => await sdk.send(new GetObjectCommand({ Bucket:'virtual-account-b', Key:sameKey })), (e: unknown) => e instanceof Error && e.name === 'NoSuchBucket');
  assert.deepEqual((await secondSdk.send(new ListBucketsCommand({}))).Buckets?.map(bucket => bucket.Name), ['virtual-account-b']);
  const copied = await secondSdk.send(new CopyObjectCommand({ Bucket:'virtual-account-b', Key:'copy.txt', CopySource:'virtual-account-b/folder/hello%20%2B%20test.txt' }));
  assert.equal(copied.CopyObjectResult?.ETag, '"copied"');
  await assert.rejects(async () => await sdk.send(new GetObjectCommand({ Bucket:'virtual-bucket', Key:'copy.txt' })));
  await assert.rejects(async () => await secondSdk.send(new CopyObjectCommand({ Bucket:'virtual-account-b', Key:'forbidden.txt', CopySource:'virtual-bucket/folder/hello%20%2B%20test.txt' })), (e: unknown) => e instanceof Error && e.name === 'AccessDenied');
  secondSdk.destroy();
  const started=await sdk.send(new CreateMultipartUploadCommand({Bucket:'virtual-bucket',Key:'large.bin'}));
  const completed=[];
  for(const [index,value] of [Buffer.alloc(5*1024*1024),Buffer.from('last-part')].entries()){
    const part=await sdk.send(new UploadPartCommand({Bucket:'virtual-bucket',Key:'large.bin',UploadId:started.UploadId,PartNumber:index+1,Body:value}));completed.push({PartNumber:index+1,ETag:part.ETag});
  }
  assert.equal((await sdk.send(new ListPartsCommand({Bucket:'virtual-bucket',Key:'large.bin',UploadId:started.UploadId}))).Parts?.length,2);
  await sdk.send(new CompleteMultipartUploadCommand({Bucket:'virtual-bucket',Key:'large.bin',UploadId:started.UploadId,MultipartUpload:{Parts:completed}}));
  assert.equal((await sdk.send(new HeadObjectCommand({Bucket:'virtual-bucket',Key:'large.bin'}))).ContentLength,5*1024*1024+9);
  await db.prepare('UPDATE connections SET max_file_bytes=2').run();
  const limited=await sdk.send(new CreateMultipartUploadCommand({Bucket:'virtual-bucket',Key:'limited.bin'}));
  await assert.rejects(()=>sdk.send(new UploadPartCommand({Bucket:'virtual-bucket',Key:'limited.bin',UploadId:limited.UploadId,PartNumber:1,Body:Buffer.from('large')})),(e: unknown)=>e instanceof Error && e.name==='EntityTooLarge');
  await sdk.send(new AbortMultipartUploadCommand({Bucket:'virtual-bucket',Key:'limited.bin',UploadId:limited.UploadId}));
  await db.prepare('UPDATE connections SET max_file_bytes=0').run();
  await assert.rejects(()=>sdk.send(new PutObjectCommand({Bucket:'virtual-bucket',Key:'folder/hello + test.txt',Body:Buffer.from('overwrite')})));
  const signer=new AwsClient({accessKeyId:credentials.accessKeyId,secretAccessKey:credentials.secretAccessKey,region:'auto',service:'s3'});
  const payloadHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('original'))),byte=>byte.toString(16).padStart(2,'0')).join('');
  const signed=await signer.sign('https://gateway.local/s3/virtual-bucket/file',{method:'PUT',body:'original',headers:{'x-amz-content-sha256':payloadHash}});
  const tampered=new Request(signed.url,{method:'PUT',headers:signed.headers,body:'changed'});
  tampered.headers.set('content-length','7');
  assert.equal((await route(tampered)).status,400);
  const before=upstreamCalls;
  const invalid=new Request(await signer.sign('https://gateway.local/s3/virtual-bucket/file',{method:'GET'}));invalid.headers.set('x-amz-date','20000101T000000Z');
  assert.equal((await route(invalid)).status,403);assert.equal(upstreamCalls,before);
  await sdk.send(new DeleteObjectCommand({Bucket:'virtual-bucket',Key:'folder/hello + test.txt'}));
  await sdk.send(new PutObjectCommand({Bucket:'virtual-bucket',Key:'bulk/one.txt',Body:Buffer.from('one')}));
  await sdk.send(new PutObjectCommand({Bucket:'virtual-bucket',Key:'bulk/two.txt',Body:Buffer.from('two')}));
  const bulk = await sdk.send(new DeleteObjectsCommand({Bucket:'virtual-bucket',Delete:{Objects:[{Key:'bulk/one.txt'},{Key:'bulk/two.txt'}]}}));
  assert.deepEqual(bulk.Deleted?.map(item=>item.Key), ['bulk/one.txt','bulk/two.txt']);
  await assert.rejects(async () => await sdk.send(new HeadObjectCommand({Bucket:'virtual-bucket',Key:'bulk/one.txt'})));
  await db.prepare('INSERT INTO users (id,name,email,password_hash,password_salt,must_change_password,created_at) VALUES (?,?,?,?,?,?,?)').bind('member','QA member','member@example.test','unused','unused',0,'now').run();
  await grantBucket(db.drizzle, db.schema, db.dialect==='postgres', 'member', 'virtual-bucket', 'read');
  const memberToken=await security.sessionToken(secret,'member',1);
  const memberEvent=(permission: 'write' | 'read')=>requestEvent({...keyEvent,cookies:{get:()=>memberToken},request:new Request('https://gateway.local/',{method:'POST',body:JSON.stringify({name:'member-key',permission})})});
  await assert.rejects(()=>keys.POST(memberEvent('write')), (e: unknown) => isHttpError(e) && e.status===403);
  const memberKey=await responseJson<{accessKeyId:string;secretAccessKey:string}>(await keys.POST(memberEvent('read')));
  const memberSigner=new AwsClient({accessKeyId:memberKey.accessKeyId,secretAccessKey:memberKey.secretAccessKey,region:'auto',service:'s3'});
  const readRequest=await memberSigner.sign('https://gateway.local/s3/virtual-bucket?list-type=2',{method:'GET'});
  assert.equal((await route(readRequest.clone() as unknown as Request)).status,200);
  assert.equal((await route(await memberSigner.sign('https://gateway.local/s3/virtual-bucket/no-write',{method:'PUT',body:'forbidden'}))).status,403);
  await db.prepare('DELETE FROM team_member_access WHERE user_id=?').bind('member').run();
  assert.equal((await route(readRequest.clone() as unknown as Request)).status,403);
  const listed=await responseJson<{keys: {secret_cipher?:string;secretAccessKey?:string}[]}>(await keys.GET(keyEvent));assert.ok(listed.keys.every(value=>!('secret_cipher' in value)&&!('secretAccessKey' in value)));
  await db.prepare('UPDATE s3_keys SET revoked=1').run();
  await assert.rejects(()=>sdk.send(new ListObjectsV2Command({Bucket:'virtual-bucket'})),(e: unknown)=>e instanceof Error && e.name==='InvalidAccessKeyId');
  const inventory = await loadRoute(vite, '/src/routes/api/pools/[id]/inventory/+server.ts');
  const poolKeys = await loadRoute(vite, '/src/routes/api/pools/[id]/keys/+server.ts');
  await db.prepare("INSERT INTO storage_pools (id, name, method, team_id) VALUES ('pool', 'combined', 'round-robin', (SELECT team_id FROM connections WHERE id='virtual-bucket'))").run();
  await db.prepare("INSERT INTO storage_pool_members VALUES ('pool', 'virtual-bucket', 0), ('pool', 'virtual-account-b', 1)").run();
  const bucketA = accounts.get('a'.repeat(32)), bucketB = accounts.get('b'.repeat(32));
  bucketA.set('duplicate.txt', Buffer.from('source A'));
  bucketB.set('duplicate.txt', Buffer.from('source B version'));
  const adminEvent = (path: string, input: unknown) => {
    const url = new URL('https://gateway.local/api/pools/pool/' + path);
    return { ...keyEvent, url, params: { id: 'pool' }, request: new Request(url, { method: 'POST', body: JSON.stringify(input) }) };
  };
  const minted = await responseJson<{endpoint:string;accessKeyId:string;secretAccessKey:string;bucket:string}>(await poolKeys.POST(adminEvent('keys', { name: 'pool-key', permission: 'write' })));
  const poolSdk = new S3Client({ endpoint: minted.endpoint, region: 'auto', forcePathStyle: true,
    credentials: { accessKeyId: minted.accessKeyId, secretAccessKey: minted.secretAccessKey },
    requestHandler: handler, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 1 });
  const Bucket = minted.bucket;
  assert.equal((await responseJson<{done:boolean}>(await inventory.POST(adminEvent('inventory', { action: 'start' })))).done, false);
  assert.equal((await responseJson<{done:boolean}>(await inventory.POST(adminEvent('inventory', { action: 'continue' })))).done, true);
  assert.equal((await responseJson<{conflicts:unknown[]}>(await inventory.GET(adminEvent('inventory', {})))).conflicts.length, 2);
  await assert.rejects(async () => await poolSdk.send(new GetObjectCommand({ Bucket, Key: 'duplicate.txt' })), (e: unknown) => e instanceof Error && e.name === 'NoSuchKey');
  await inventory.POST(adminEvent('inventory', { action: 'resolve', key: 'duplicate.txt', connectionId: 'virtual-account-b' }));
  const resolved = await poolSdk.send(new GetObjectCommand({ Bucket, Key: 'duplicate.txt' }));
  assert.ok(resolved.Body); assert.equal(await resolved.Body.transformToString(), 'source B version');
  for (const Key of ['new-a.txt', 'new-b.txt']) await poolSdk.send(new PutObjectCommand({ Bucket, Key, Body: Buffer.from(Key) }));
  assert.equal(bucketA.has('new-a.txt'), true);
  assert.equal(bucketB.has('new-b.txt'), true);
  assert.equal(bucketB.has('new-a.txt'), false);
  const poolPage = await poolSdk.send(new ListObjectsV2Command({ Bucket, Prefix: 'new-', MaxKeys: 1 }));
  assert.deepEqual(poolPage.Contents?.map(item => item.Key), ['new-a.txt']);
  const poolNext = await poolSdk.send(new ListObjectsV2Command({ Bucket, Prefix: 'new-', ContinuationToken: poolPage.NextContinuationToken }));
  assert.deepEqual(poolNext.Contents?.map(item => item.Key), ['new-b.txt']);
  await poolSdk.send(new DeleteObjectCommand({ Bucket, Key: 'new-b.txt' }));
  assert.equal(bucketB.has('new-b.txt'), false);
  await assert.rejects(async () => await poolSdk.send(new GetObjectCommand({ Bucket: 'virtual-bucket', Key: 'new-a.txt' })), (e: unknown) => e instanceof Error && e.name === 'NoSuchBucket');
  const multi = await poolSdk.send(new CreateMultipartUploadCommand({ Bucket, Key: 'pool-multipart.bin' }));
  const part = await poolSdk.send(new UploadPartCommand({ Bucket, Key: 'pool-multipart.bin', UploadId: multi.UploadId, PartNumber: 1, Body: Buffer.from('pinned data') }));
  assert.equal((await poolSdk.send(new ListPartsCommand({ Bucket, Key: 'pool-multipart.bin', UploadId: multi.UploadId }))).Parts?.length, 1);
  const complete = await poolSdk.send(new CompleteMultipartUploadCommand({ Bucket, Key: 'pool-multipart.bin', UploadId: multi.UploadId,
    MultipartUpload: { Parts: [{ PartNumber: 1, ETag: part.ETag }] } }));
  assert.equal(complete.Bucket, Bucket);
  assert.equal(bucketA.has('pool-multipart.bin'), true);
  assert.equal(bucketB.has('pool-multipart.bin'), false);
  assert.equal((await poolSdk.send(new HeadObjectCommand({ Bucket, Key: 'pool-multipart.bin' }))).ContentLength, 11);
  const aborted = await poolSdk.send(new CreateMultipartUploadCommand({ Bucket, Key: 'abort-pool.bin' }));
  await poolSdk.send(new AbortMultipartUploadCommand({ Bucket, Key: 'abort-pool.bin', UploadId: aborted.UploadId }));
  await poolSdk.send(new PutObjectCommand({ Bucket, Key: 'abort-pool.bin', Body: Buffer.from('replacement') }));
  await db.prepare("UPDATE storage_pools SET method = 'priority' WHERE id = 'pool'").run();
  await poolSdk.send(new PutObjectCommand({ Bucket, Key: 'priority.bin', Body: Buffer.from('preferred') }));
  assert.equal(bucketA.has('priority.bin'), true);
  await db.prepare("UPDATE storage_pools SET method = 'free-space' WHERE id = 'pool'").run();
  await db.prepare("UPDATE connections SET quota_bytes = 100 WHERE id = 'virtual-bucket'").run();
  await db.prepare("UPDATE connections SET quota_bytes = 1000 WHERE id = 'virtual-account-b'").run();
  await db.prepare("INSERT INTO quota_state (connection_id, generation) VALUES ('virtual-bucket', 'scan-a'), ('virtual-account-b', 'scan-b') ON CONFLICT (connection_id) DO UPDATE SET generation = excluded.generation").run();
  await poolSdk.send(new PutObjectCommand({ Bucket, Key: 'free-space.bin', Body: Buffer.from('more room') }));
  assert.equal(bucketB.has('free-space.bin'), true);
  await poolSdk.send(new DeleteObjectCommand({ Bucket, Key: 'duplicate.txt' }));
  assert.equal(bucketA.has('duplicate.txt'), true);
  assert.equal(bucketB.has('duplicate.txt'), false);
  await inventory.POST(adminEvent('inventory', { action: 'start' }));
  await inventory.POST(adminEvent('inventory', { action: 'continue' }));
  const rediscovered = await poolSdk.send(new GetObjectCommand({ Bucket, Key: 'duplicate.txt' }));
  assert.ok(rediscovered.Body); assert.equal(await rediscovered.Body.transformToString(), 'source A');
  await poolKeys.DELETE(adminEvent('keys?accessKeyId=' + minted.accessKeyId, {}));
  await assert.rejects(async () => await poolSdk.send(new ListObjectsV2Command({ Bucket })), (e: unknown) => e instanceof Error && e.name === 'InvalidAccessKeyId');
  poolSdk.destroy();
  console.log('Passed: pool credential scope, legacy inventory conflicts, three placement methods, multipart, paginated listing, routed delete.');
  sdk.destroy();
  console.log('Passed: AWS S3 SDK object and multipart operations, encoded keys, no overwrite, payload verification, limits, time checks, and key revocation.');
} finally {db.close();await vite.close();}
