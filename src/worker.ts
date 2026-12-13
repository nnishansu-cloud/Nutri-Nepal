import {productLookup} from './product.ts';
import { idPattern, kinds, validateRecord } from './domain.ts';
import { passkey } from './passkeys.ts';
import paths from './legacy-paths.json' with {type:'json'};

interface Env { DB: D1Database; ASSETS: Fetcher }
interface User { id: string; email: string; role: string }
interface Row { id: string; kind: string; body: string|null; revision: number; sequence: number; mutation: string }
const legacy = new Set(paths);
const encode = new TextEncoder();
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(value))), x => x.toString(16).padStart(2,'0')).join('');
const result = (body: unknown, status=200, headers: HeadersInit={}) => Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const fail = (error: string,status=400) => result({error},status);
const unpack = (row: Row) => ({...row,body:row.body === null ? null : JSON.parse(row.body)});
const cookie = '__Host-nn_session';
const sessionToken = (request: Request) => request.headers.get('cookie')?.split(/;\s*/).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1);
const sessionHeader = (token: string, age: number) => ({'Set-Cookie':cookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age});

async function readJson(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw Error('Expected JSON');
  const reader = request.body?.getReader();
  if (!reader) throw Error('Missing body');
  let size = 0;
  let raw = '';
  const decoder = new TextDecoder();
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 100_000) { await reader.cancel(); throw Error('Record exceeded 100 KB'); }
    raw += decoder.decode(value,{stream:true});
  }
  const data = JSON.parse(raw+decoder.decode());
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid JSON');
  return data;
}

async function rate(db: D1Database,value:string, limit:number) {
  const key=await hash(value);
  const now=Date.now();
  const row=await db.prepare('INSERT INTO wellness_rate VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count').bind(key,now+900000,now,now).first<{count:number}>();
  return !!row && row.count<=limit;
}

async function signIn(db:D1Database,user:User) {
  const token=crypto.randomUUID()+crypto.randomUUID();
  await db.batch([
    db.prepare('DELETE FROM wellness_sessions WHERE user_id=? AND expires<=?').bind(user.id,Date.now()),
    db.prepare('INSERT INTO wellness_sessions VALUES(?,?,?)').bind(await hash(token),user.id,Date.now()+2592000000)
  ]);
  return result({id:user.id,email:user.email,role:user.role},200,sessionHeader(token,2592000));
}

async function api(request:Request,env:Env,url:URL) {
  const {DB:db}=env;
  const path=url.pathname.slice(5);
  const method=request.method;
  if (!['GET','POST','DELETE'].includes(method)) return fail('Method unavailable',405);
  let data;
  if (method!=='GET') {
    if (request.headers.get('origin')!==url.origin) return fail('Invalid origin',403);
    try {data=await readJson(request);} catch {return fail('Invalid or oversized request');}
  }
  const token=sessionToken(request);
  const key=token && token.length===72 ? await hash(token) : null;
  const user=key ? await db.prepare('SELECT u.id,u.email,u.role FROM wellness_users u JOIN wellness_sessions s ON s.user_id=u.id WHERE s.hash=? AND s.expires>?').bind(key,Date.now()).first<User>() : null;
  if (method==='POST' && /^passkey-(register|login)-(begin|finish)$/.test(path)) {
    const ip=request.headers.get('CF-Connecting-IP') ?? 'local';
    if (!await rate(db,'passkey:'+ip,40)) return fail('Try again in 15 minutes',429);
    try {
      const outcome=await passkey(db,url,user,path,data);
      if ('user' in outcome && outcome.user) {
        if (user && user.id!==outcome.user.id) return fail('Use the passkey for the signed-in account',403);
        if (user && user.id===outcome.user.id && path==='passkey-login-finish') {
          const proof=crypto.randomUUID();
          await db.prepare("INSERT INTO wellness_challenges VALUES (?,'delete-confirmed',?,NULL,'',?)").bind(proof,user.id,Date.now()+120000).run();
          return result({proof});
        }
        return signIn(db,outcome.user);
      }
      return result(outcome);
    } catch { return fail('Passkey request failed or expired',400); }
  }
  if (!user) return fail('Sign in to continue',401);
  if (path==='session' && method==='GET') return result(user);
  if (path==='logout' && method==='POST') {
    await db.prepare('DELETE FROM wellness_sessions WHERE hash=?').bind(key).run();
    return result({},200,sessionHeader('',0));
  }
  if (path==='account' && method==='DELETE') {
    const passkeyConfirmed=await db.prepare("DELETE FROM wellness_challenges WHERE id=? AND purpose='delete-confirmed' AND user_id=? AND expires>? RETURNING id").bind(typeof data.proof==='string'?data.proof:'',user.id,Date.now()).first();
    if (!passkeyConfirmed) return fail('Fresh passkey confirmation required',403);
    await db.prepare('DELETE FROM wellness_users WHERE id=?').bind(user.id).run();
    return result({},200,sessionHeader('',0));
  }
  if (path==='changes' && method==='GET') {
    const since=Number(url.searchParams.get('since') ?? 0);
    if (!Number.isSafeInteger(since) || since<0) return fail('Invalid cursor');
    const {results}=await db.prepare('SELECT id,kind,body,revision,sequence,mutation FROM wellness_records WHERE user_id=? AND sequence>? ORDER BY sequence LIMIT 100').bind(user.id,since).all<Row>();
    return result({records:results.map(unpack),cursor:results.at(-1)?.sequence ?? since,more:results.length===100});
  }
  if (path==='record' && method==='POST') {
    const {id,kind,body,revision,mutation}=data;
    if (typeof id!=='string' || !idPattern.test(id) || typeof mutation!=='string' || !idPattern.test(mutation) ||
        !Number.isSafeInteger(revision) || revision<0 || !kinds.some(value=>value===kind) || (body!==null && !validateRecord(kind,body)) ||
        (kind==='profile')!==(id==='profile')) return fail('Invalid record');
    const existing=await db.prepare('SELECT id,kind,body,revision,sequence,mutation FROM wellness_records WHERE user_id=? AND id=?').bind(user.id,id).first<Row>();
    if (existing?.mutation===mutation) return result(unpack(existing));
    if ((existing?.revision ?? 0)!==revision || (existing && existing.kind!==kind)) return result({error:'Record changed on another device',record:existing && unpack(existing)},409);
    if (body===null && !existing) return fail('Record unavailable',404);
    const sql = existing
      ? 'UPDATE wellness_records SET body=?,revision=revision+1,sequence=(SELECT COALESCE(MAX(sequence),0)+1 FROM wellness_records WHERE user_id=?),mutation=? WHERE user_id=? AND id=? AND revision=? RETURNING id,kind,body,revision,sequence,mutation'
      : 'INSERT INTO wellness_records(user_id,id,kind,body,revision,sequence,mutation) SELECT ?,?,?,?,1,COALESCE(MAX(sequence),0)+1,? FROM wellness_records WHERE user_id=? ON CONFLICT(user_id,id) DO NOTHING RETURNING id,kind,body,revision,sequence,mutation';
    const value=body===null ? null : JSON.stringify(body);
    const row=await db.prepare(sql).bind(...(existing ? [value,user.id,mutation,user.id,id,revision] : [user.id,id,kind,value,mutation,user.id])).first<Row>();
    if (row) return result(unpack(row));
    const latest=await db.prepare('SELECT id,kind,body,revision,sequence,mutation FROM wellness_records WHERE user_id=? AND id=?').bind(user.id,id).first<Row>();
    return latest?.mutation===mutation ? result(unpack(latest)) : result({error:'Record changed on another device',record:latest && unpack(latest)},409);
  }
  if (path==='professional-request' && method==='POST' && user.role==='user') {
    await db.prepare('UPDATE wellness_users SET professional_requested=1 WHERE id=?').bind(user.id).run();
    return result({});
  }
  if (path==='admin-verify' && method==='POST' && user.role==='admin') {
    const changed=await db.prepare("UPDATE wellness_users SET role='professional',professional_requested=0 WHERE id=? AND role='user' AND professional_requested=1").bind(String(data.id)).run();
    return changed.meta.changes ? result({}) : fail('Request unavailable',404);
  }
  if (path==='consent' && user.role==='user' && method!=='GET') {
    if (typeof data.professional!=='string' || !idPattern.test(data.professional)) return fail('Invalid professional');
    if (method==='DELETE') {
      await db.prepare('DELETE FROM wellness_consent WHERE client_id=? AND professional_id=?').bind(user.id,data.professional).run();
      return result({});
    }
    const changed=await db.prepare("INSERT OR IGNORE INTO wellness_consent SELECT ?,id,? FROM wellness_users WHERE id=? AND role='professional'").bind(user.id,Date.now(),data.professional).run();
    return changed.meta.changes ? result({}) : fail('Professional unavailable',404);
  }
  if (path==='care' && method==='GET') {
    const sql = user.role==='admin'
      ? "SELECT id,email,1 AS pending FROM wellness_users WHERE role='user' AND professional_requested=1 LIMIT 50"
      : user.role==='professional'
      ? "SELECT u.id,u.email,1 AS shared FROM wellness_users u JOIN wellness_consent c ON c.client_id=u.id WHERE c.professional_id=? LIMIT 50"
      : "SELECT u.id,u.email,c.since IS NOT NULL AS shared FROM wellness_users u LEFT JOIN wellness_consent c ON c.professional_id=u.id AND c.client_id=? WHERE u.role='professional' LIMIT 50";
    const {results}=await db.prepare(sql).bind(...(user.role==='admin'?[]:[user.id])).all();
    return result({people:results});
  }
  if (path==='care-detail' && (method==='GET'||method==='POST') && user.role!=='admin') {
    const id=method==='GET'?url.searchParams.get('id'):data.id;
    if (typeof id!=='string'||!idPattern.test(id)) return fail('Invalid account');
    const client=user.role==='professional'?id:user.id;
    const professional=user.role==='professional'?user.id:id;
    const permission=await db.prepare("SELECT c.since FROM wellness_consent c JOIN wellness_users p ON p.id=c.professional_id WHERE c.client_id=? AND c.professional_id=? AND p.role='professional'").bind(client,professional).first();
    if(!permission) return fail('Consent required',403);
    if (method==='GET') {
      const entries=await db.prepare("SELECT kind,body,created FROM wellness_care WHERE client_id=? AND professional_id=? ORDER BY created DESC LIMIT 50").bind(client,professional).all();
      const progress=user.role==='professional'
        ? (await db.prepare("SELECT id,kind,body,revision,sequence,mutation FROM wellness_records WHERE user_id=? AND kind IN ('weight','water') AND body IS NOT NULL ORDER BY sequence DESC LIMIT 50").bind(client).all<Row>()).results.map(unpack)
        : [];
      return result({entries:entries.results,progress});
    }
    const allowed=user.role==='professional'?['message','consultation','recommendation','plan']:['message','consultation'];
    if (!allowed.includes(data.kind)||typeof data.body!=='string'||!data.body.trim()||data.body.length>1500) return fail('Invalid consultation entry');
    const changed=await db.prepare("INSERT INTO wellness_care SELECT ?,c.client_id,c.professional_id,?,?,?,? FROM wellness_consent c JOIN wellness_users p ON p.id=c.professional_id WHERE c.client_id=? AND c.professional_id=? AND p.role='professional'").bind(crypto.randomUUID(),user.id,data.kind,data.body,Date.now(),client,professional).run();
    return changed.meta.changes ? result({}) : fail('Consent required',403);
  }
  return fail('Unknown endpoint',404);
}

export default {
  async fetch(request:Request,env:Env,ctx?:ExecutionContext): Promise<Response> {
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/product/'))return productLookup(request,url,ctx);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(request,env,url); } catch { return fail('Service temporarily unavailable',503); }
    }
    const asset=(path:string) => env.ASSETS.fetch(new Request(new URL(path,url),request));
    if (url.pathname==='/robots.txt') return new Response('User-agent: *\nDisallow: /\n',{headers:{'Content-Type':'text/plain; charset=UTF-8'}});
    if (['/','/app','/app/','/app/index.html'].includes(url.pathname)) {
      const response=await asset('/app/index.html');
      const headers=new Headers(response.headers);
      headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob: https://images.openfoodfacts.org; script-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'");
      headers.set('X-Robots-Tag','noindex, nofollow');
      headers.set('Permissions-Policy','camera=(self), microphone=()');
      headers.set('Referrer-Policy','no-referrer');
      headers.set('X-Content-Type-Options','nosniff');
      return new Response(response.body,{status:response.status,headers});
    }
    const path=url.pathname.replace(/\/$/,'')||'/';
    if (legacy.has(path)||path==='/legacy-home') {
      const nepali=path==='/ne'||path.startsWith('/ne/');
      const route=nepali ? (path.slice(3)||'/') : path;
      const pages: Record<string,string> = {
        '/':'home','/legacy-home':'home','/dashboard':'home','/planner':'diet','/tracker':'diary',
        '/calculators':'calculators','/foods':'foods','/recipes':'recipes','/about':'about',
        '/contact':'about','/disclaimer':'about','/privacy':'privacy','/install':'install'
      };
      const target=new URL('/',url);
      if(nepali)target.searchParams.set('lang','ne');
      target.hash=route.startsWith('/recipes/')?route.slice(1):pages[route]??'home';
      return Response.redirect(target,302);
    }
    return env.ASSETS.fetch(request);
  }
};
