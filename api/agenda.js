import {createHash, randomBytes, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const derive = promisify(scrypt);
const publicActions = new Set(['availability','services','request']);
const actions = new Set([...publicActions,'login','logout','adminRead','adminSave','adminRule']);
const cookie = 'petshop_session';
const tabIdFormat = /^[a-f0-9]{32}$/;
const defaultSessionSeconds = 8*60*60;
const rememberSessionSeconds = 30*24*60*60;
const digest = value => createHash('sha256').update(value).digest('hex');
const maxBody = 12000;
const localRates = new Map();

function localLimit(key, max) {
  const minute = Math.floor(Date.now()/60000);
  const current = localRates.get(key) || {minute,count:0};
  if (current.minute !== minute) {current.minute = minute;current.count = 0;}
  if (localRates.size > 2048) {
    for (const [id, value] of localRates) if (value.minute !== minute) localRates.delete(id);
    if (localRates.size > 2048 && !localRates.has(key)) return false;
  }
  localRates.set(key,current);
  return ++current.count <= max;
}

async function call(action, data) {
  const {GAS_URL:url, GATEWAY_SECRET:secret} = process.env;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url || '') || !(secret?.length >= 43)) {
    return {ok:false,error:'A agenda ainda não foi conectada.'};
  }
  const response = await fetch(url, {
    method:'POST', body:JSON.stringify({action,data,secret}), signal:AbortSignal.timeout(16000)
  });
  if (!response.ok) throw new Error('Apps Script indisponível.');
  const result = await response.json();
  if (typeof result?.ok !== 'boolean') throw new Error('Resposta inválida.');
  return result;
}

async function readBody(req) {
  if (req.body !== undefined) {
    const value = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (value.length > maxBody) throw new Error('Corpo grande.');
    return JSON.parse(value);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody) throw new Error('Corpo grande.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks));
}

export default async function handler(req,res,{publicOnly = false} = {}) {
  const send = (status,data) => {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  };
  const fail = (status,error) => send(status,{ok:false,error});
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow','POST');
    return fail(405,'Método inválido.');
  }
  const local = process.env.PETSHOP_LOCAL === '1';
  const origin = (local ? 'http://' : 'https://') + req.headers.host;
  if (req.headers.origin !== origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    return fail(403,'Origem inválida.');
  }
  if (Number(req.headers['content-length']) > maxBody) return fail(413,'Dados excedem o limite.');
  let body;
  try {body = await readBody(req);} catch {return fail(400,'Dados inválidos.');}
  if (!body || !actions.has(body.action)) return fail(400,'Operação inválida.');
  const {action} = body;
  if (publicOnly && !publicActions.has(action)) return fail(403,'O painel fica fora do teste na rede local.');
  const client = digest((process.env.GATEWAY_SECRET || '') + '|' +
    (req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown'));
  if (publicActions.has(action) && !localLimit(client,60)) return fail(429,'Muitas consultas. Aguarde um minuto.');
  if (action === 'services') {
    const [{SERVICES},{config}] = await Promise.all([import('../js/rules.js'),import('../js/config.js')]);
    const {name,slogan,whatsapp,instagram,address,mapsEmbed,mapsDirections,opens,closes,photos,siteUrl} = config;
    return send(200,{ok:true,services:SERVICES,config:{name,slogan,whatsapp,instagram,address,mapsEmbed,mapsDirections,opens,closes,photos,siteUrl}});
  }
  try {
    const {ADMIN_USER:user, ADMIN_PASSWORD_HASH:stored} = process.env;
    const sessionId = (token,tabId) => digest(stored+'|'+token+(tabId?'|'+tabId:''));
    const writeCookie = (token,age) => res.setHeader('Set-Cookie',cookie+'='+token+
      '; Path=/api/agenda; HttpOnly; SameSite=Strict'+(age===undefined?'':'; Max-Age='+age)+(local ? '' : '; Secure'));
    if (action === 'login') {
      if (!user || !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored || '')) return fail(503,'Login ainda não configurado.');
      if (typeof body.password !== 'string' || body.password.length > 256 || typeof body.user !== 'string' || body.user.length > 128) {
        return fail(400,'Informe usuário e senha.');
      }
      const gate = await call('loginGate',{});
      if (!gate.ok) return fail(gate.error.startsWith('Muitas') ? 429 : 503,gate.error);
      const [salt,key] = stored.split(':');
      const actual = await derive(body.password,Buffer.from(salt,'hex'),64,{N:131072,r:8,p:1,maxmem:256*1024*1024});
      const passwordValid = timingSafeEqual(actual,Buffer.from(key,'hex'));
      if (!passwordValid || body.user !== user) return fail(401,'Usuário ou senha inválidos.');
      const tabOnly=body.remember===false;
      const tabId=tabOnly ? body.tabId : undefined;
      if (tabOnly && !tabIdFormat.test(tabId || '')) return fail(400,'Recarregue a aba e tente novamente.');
      const token=(tabOnly?'t.':'')+randomBytes(32).toString('hex');
      const remember=body.remember===true;
      const result=await call('sessionCreate',{session:sessionId(token,tabId),remember});
      if (!result.ok) return fail(503,result.error);
      const age=remember && result.expiresInSeconds===rememberSessionSeconds ? rememberSessionSeconds : defaultSessionSeconds;
      writeCookie(token,tabOnly ? undefined : age);
      return send(200,{ok:true});
    }
    if (!publicActions.has(action)) {
      const token=(req.headers.cookie || '').match(/(?:^|;\s*)petshop_session=((?:t\.)?[a-f0-9]{64})(?:;|$)/)?.[1];
      if (!token) return fail(401,'Entre no painel para continuar.');
      const tabId=token.startsWith('t.') ? body.tabId : undefined;
      if (token.startsWith('t.') && !tabIdFormat.test(tabId || '')) return fail(401,'Entre no painel nesta aba.');
      if (action==='logout') writeCookie('',0);
      const result=await call(action,{...body,tabId:undefined,session:sessionId(token,tabId)});
      return send(result.ok ? 200 : result.unauthorized ? 401 : 400,result);
    }
    const {month,booking,key} = body;
    const result = await call(action,{month,booking,key,client});
    return send(result.ok ? 200 : result.error.startsWith('Muitas') ? 429 : 400,result);
  } catch {
    return fail(503,'Não foi possível conectar à agenda. Tente novamente.');
  }
}
