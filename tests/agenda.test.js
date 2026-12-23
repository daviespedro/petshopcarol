import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, scryptSync} from 'node:crypto';
import vm from 'node:vm';
import {agendaYear, NORMAL, SERVICES, bookingFields, dateKey, daysInMonth, localClock, scheduleFor, validDate, weekday, weightOf} from '../js/rules.js';
import {whatsappUrl} from '../js/calendar.js';
import {readAvailability} from '../js/api.js';
import handler from '../api/agenda.js';

const source = ['../js/rules.js','../apps-script/layout.mjs','../apps-script/Code.gs']
  .map(file=>readFileSync(new URL(file,import.meta.url),'utf8')).join('\n').replace(/^export /gm,'');
const DATE = '2028-02-29';
const secret='s'.repeat(43);
const weekly = [0,2,3,4,5,6].flatMap(day=>NORMAL.map(time=>[String(day),time,'1']));
const example = {name:'Ana & João',pet:'Pérola',species:'Gato',breed:'Siamês',service:SERVICES[0],
  phone:'(12) 99999-9999',weight:'4,5',date:DATE,time:'09:30'};
const requestKey = number => '00000000-0000-4000-8000-'+String(number).padStart(12,'0');

function backend() {
  let email='owner@example.test', clock='2028-02-29 09:00', sequence=0, locked=false;
  const properties={ADMIN_EMAIL:email,SHEET_ID:'fake',GATEWAY_SECRET:secret};
  const data={Agenda:[[]],Semana:[[],...weekly.map(row=>[...row])],'Exceções':[[]]};
  const sheets={getSheetByName:name=>({
    getParent:()=>sheets,getName:()=>name,getMaxRows:()=>1000,getLastRow:()=>data[name].findLastIndex((row,i)=>i===0||row.some(Boolean))+1,
    getRange(row,col,height=1,width=1) {
      const get=()=>Array.from({length:height},(_,i)=>Array.from({length:width},(_,j)=>
        String(data[name][row+i-1]?.[col+j-1]??'')));
      const set=values=>{
        assert.ok(locked,'Writes must acquire the script lock');
        values.forEach((value,i)=> {
          const index=row+i-1;
          data[name][index] ||= [];
          value.forEach((cell,j)=>{data[name][index][col+j-1]=cell;});
        });
        return range;
      };
      const range={getDisplayValues:get,setValues:set,setValue:value=>set([[value]]),getRow:()=>row,getLastRow:()=>row+height-1,
        getSheet:()=>sheets.getSheetByName(name),setNumberFormat:()=>range,clearContent:()=>set(get().map(r=>r.map(()=>'')))};
      return range;
    }
  })};
  const cache=new Map();
  const context=vm.createContext({
    Session:{getActiveUser:()=>({getEmail:()=>email})},
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties[key],getProperties:()=>({...properties}),
      setProperty:(key,value)=>{properties[key]=value;},deleteProperty:key=>delete properties[key]})},
    LockService:{getScriptLock:()=>({waitLock(){assert.ok(!locked);locked=true;},releaseLock(){locked=false;}})},
    CacheService:{getScriptCache:()=>({get:key=>cache.get(key),put:(key,value)=>cache.set(key,value)})},
    SpreadsheetApp:{openById:()=>sheets,flush(){}},
    Utilities:{formatDate:()=>clock,getUuid:()=>requestKey(++sequence),DigestAlgorithm:{SHA_256:'sha256'},
      computeDigest:(algorithm,text)=>createHash(algorithm).update(text).digest(),base64EncodeWebSafe:bytes=>bytes.toString('base64url')},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this;}})}
  });
  vm.runInContext(source,context);
  const post=(action,payload={},key=secret)=>JSON.parse(context.doPost({
    postData:{contents:JSON.stringify({action,data:payload,secret:key})}
  }).text);
  return {post,data,context,expire:id=>{properties['session:'+id]='0';},setClock:value=>clock=value,setEmail:value=>email=value,edit:(name,row,changes)=>{
    const index=row-1;
    data[name][index] ||= [];
    for(const [column,value] of Object.entries(changes)) data[name][index][column-1]=value;
    context.processarEdicao_({range:sheets.getSheetByName(name).getRange(row,1)});
  }};
}

test('calendário dos 12 meses, bissexto, virada de ano em São Paulo',()=>{
  assert.deepEqual(Array.from({length:12},(_,i)=>daysInMonth('2028-'+String(i+1).padStart(2,'0'))),
    [31,29,31,30,31,30,31,31,30,31,30,31]);
  assert.equal(validDate('2027-02-29'),false);
  assert.equal(validDate(dateKey('2028-02',29)),true);
  assert.equal(weekday(DATE),2);
  assert.equal(localClock(new Date('2028-01-01T02:59:00Z')),'2027-12-31 23:59');
  assert.equal(localClock(new Date('2028-01-01T03:00:00Z')),'2028-01-01 00:00');
  const b=backend();
  b.setClock('2029-01-01 08:00');
  assert.equal(b.post('availability',{month:'2028-12'}).reset,true);
  assert.equal(Object.keys(b.post('availability',{month:'2029-01'}).days).length,31);
});

test('mesmo dia, horários passados, segunda fechada e exceções de férias',()=>{
  const b=backend();
  b.setClock('2028-02-29 09:30');
  const month=b.post('availability',{month:'2028-02'});
  assert.equal(month.days['2028-02-28'].state,'past');
  assert.equal(month.days[DATE].slots[0].state,'past');
  assert.equal(month.days[DATE].slots[1].state,'available');
  assert.equal(b.post('request',{booking:example,key:requestKey(100)}).ok,false);
  assert.equal(b.post('request',{booking:{...example,time:'10:30'},key:requestKey(101)}).ok,true);
  b.setClock('2028-02-25 09:00');
  assert.equal(b.post('availability',{month:'2028-02'}).days['2028-02-28'].state,'unavailable');
  b.edit('Exceções',2,{1:'2028-02-26',2:'*',3:0,4:'2028-02-29'});
  b.edit('Exceções',3,{1:'2028-02-28',2:'10:30',3:2});
  const days=b.post('availability',{month:'2028-02'}).days;
  assert.equal(days['2028-02-27'].state,'blocked');
  assert.deepEqual(days['2028-02-28'].slots,[{time:'10:30',state:'available'}]);
  assert.equal(scheduleFor(DATE,[],[{date:DATE,time:'10:30',capacity:3}]).slots.get('10:30'),3);
});

test('pendência, deduplicação, confirmação por API e planilha, capacidade e cancelamento',()=>{
  const b=backend();
  const post=b.post;
  const available=()=>post('availability',{month:'2028-02'}).days[DATE].slots[0].state;
  assert.deepEqual(post('request',{booking:example,key:requestKey(100)}),{ok:true});
  assert.deepEqual(post('request',{booking:example,key:requestKey(100)}),{ok:true});
  assert.deepEqual(post('request',{booking:example,key:requestKey(102)}),{ok:true});
  assert.equal(b.data.Agenda.length,2);
  const other={...example,pet:'Lua'};
  assert.deepEqual(post('request',{booking:other,key:requestKey(101)}),{ok:true});
  assert.equal(b.data.Agenda.length,3);
  assert.notEqual(b.data.Agenda[1][12],b.data.Agenda[2][12]);
  assert.equal(available(),'available');
  assert.equal(post('sessionCreate',{session:'test-session'}).ok,true);
  const read=()=>post('adminRead',{month:'2028-02',session:'test-session'}).bookings;
  const adminSave=(booking,status)=>post('adminSave',{
    id:booking.id,revision:booking.revision,booking,status,session:'test-session'
  });
  const first=read()[0], staleSecond=read()[1];
  assert.ok(adminSave(first,'Confirmado').ok);
  assert.equal(available(),'busy');
  assert.match(adminSave(staleSecond,'Confirmado').error,/lotado/);
  b.edit('Agenda',3,{3:'Confirmado'});
  assert.equal(read()[1].status,'Pendente');
  assert.match(read()[1].warning,/lotado/);
  assert.match(adminSave(staleSecond,'Recusado').error,/mudou/);
  assert.ok(adminSave(read()[0],'Cancelado').ok);
  assert.equal(available(),'available');
  b.edit('Agenda',3,{3:'Confirmado'});
  assert.equal(read()[1].status,'Confirmado');
  assert.equal(available(),'busy');
  assert.equal(post('adminRule',{type:'exceptions',rule:{date:DATE,time:'09:30',capacity:2},session:'test-session'}).ok,true);
  assert.equal(available(),'available');
  b.edit('Agenda',4,{1:DATE,2:'09:30',3:'Confirmado',4:'Maria',5:'Sol',6:'Gato',7:'SRD',8:'3,5',9:SERVICES[0],10:'11999999999'});
  assert.equal(read()[2].status,'Confirmado');
  assert.equal(available(),'busy');
  const rule=post('adminRead',{month:'2028-02',session:'test-session'}).rules.exceptions[0];
  assert.match(post('adminRule',{type:'exceptions',row:rule.row,revision:rule.revision,remove:true,session:'test-session'}).error,/atendimento confirmado/);
  const publicOutput=JSON.stringify(post('availability',{month:'2028-02'}));
  for(const privateValue of ['Pérola','Lua','11999999999','Siamês','revision','test-session']) {
    assert.ok(!publicOutput.includes(privateValue));
  }
  assert.equal(post('logout',{session:'test-session'}).ok,true);
  assert.equal(post('adminRead',{month:'2028-02',session:'test-session'}).unauthorized,true);
});

test('alteração direta inválida preserva horário confirmado e exibe aviso',()=>{
  const b=backend();
  b.edit('Agenda',2,{1:DATE,2:'09:30',3:'Confirmado',4:'Ana',5:'Sol',6:'Gato',7:'SRD',8:'4',9:SERVICES[0],10:'11999999999'});
  b.edit('Agenda',2,{2:'12:30'});
  const state=b.post('availability',{month:'2028-02'});
  assert.equal(state.days[DATE].slots.find(s=>s.time==='09:30').state,'busy');
  const [booking]=b.context.adminFromSheet('adminRead',{month:'2028-02'}).bookings;
  assert.equal(booking.confirmedTime,'09:30');
  assert.match(booking.warning,/lotado/);
});

test('bloqueio e liberação na planilha e painel, regras inválidas falham sem inventar horários',()=>{
  const b=backend();
  const states=()=>b.post('availability',{month:'2028-02'});
  b.edit('Exceções',2,{1:DATE,2:'09:30',3:0});
  assert.ok(states().days[DATE].slots.every(s=>s.time!=='09:30'));
  const read=b.context.adminFromSheet('adminRead',{month:'2028-02'});
  const {row,revision}=read.rules.exceptions[0];
  b.context.adminFromSheet('adminRule',{type:'exceptions',row,revision,remove:true});
  assert.equal(states().days[DATE].slots[0].time,'09:30');
  b.edit('Semana',2,{3:'não é capacidade'});
  assert.equal(states().ok,false);
  assert.match(b.context.adminFromSheet('adminRead',{month:'2028-02'}).rules.issues[0],/linha 2/);
});

test('validação e normalização de peso, formulário e mensagem do WhatsApp',()=>{
  assert.deepEqual(['1','4,50','10.5'].map(weightOf),[1,4.5,10.5]);
  for (const weight of ['0','-1',' ', '1e4','1,5.4','Infinity']) assert.throws(()=>bookingFields({...example,weight}),/peso/);
  for (const name of ['=IMPORTXML()', '+1+1','-2','@teste','']) {
    assert.throws(()=>bookingFields({...example,name}),/texto válido/);
  }
  for (const invalid of [{species:'Outro'},{service:'Outro'},{phone:'12'},{date:'2028-02-31'}]) {
    assert.throws(()=>bookingFields({...example,...invalid}));
  }
  const clean=bookingFields(example);
  const url=new URL(whatsappUrl('5512999999999',clean));
  assert.equal(url.origin+url.pathname,'https://wa.me/5512999999999');
  assert.ok(!url.searchParams.get('text').includes('Observações:'));
  const notesUrl=new URL(whatsappUrl('5512999999999',{...clean,notes:'  Tem medo do secador & de barulhos.  '}));
  assert.ok(notesUrl.searchParams.get('text').includes('Observações: Tem medo do secador & de barulhos.'));
  const blankNotesUrl=new URL(whatsappUrl('5512999999999',{...clean,notes:'  '}));
  assert.ok(!blankNotesUrl.searchParams.get('text').includes('Observações:'));
  for (const value of ['Ana & João','Pérola','gato','Siamês','4,5 kg','29/02/2028','09:30',SERVICES[0],'12999999999']) {
    assert.ok(url.searchParams.get('text').includes(value));
  }
});

test('Apps Script nega operação sem chave ou sessão, limita login e verifica conta Google',()=>{
  const b=backend();
  assert.equal(b.post('adminRead',{month:'2028-02'},'invalid').ok,false);
  assert.equal(b.post('adminRead',{month:'2028-02'}).unauthorized,true);
  for(let attempt=0;attempt<8;attempt++) assert.equal(b.post('loginGate').ok,true);
  assert.match(b.post('loginGate').error,/Muitas tentativas/);
  assert.equal(b.post('sessionCreate',{session:'expiring'}).ok,true);
  assert.equal(b.post('sessionCreate',{session:'remembered',remember:true}).expiresInSeconds,30*24*60*60);
  assert.equal(b.post('sessionCreate',{session:'temporary',remember:false}).expiresInSeconds,8*60*60);
  b.expire('expiring');
  assert.equal(b.post('adminRead',{month:'2028-02',session:'expiring'}).unauthorized,true);
  b.setEmail('visitor@example.test');
  assert.throws(()=>b.context.adminFromSheet('adminRead',{month:'2028-02'}),/autorizada/);
});

test('função Vercel valida origem, senha, sessão HttpOnly e logout',async t=>{
  const b=backend();
  const salt=Buffer.alloc(16,1), password='senha exclusivamente de teste';
  const previous={...process.env}, nativeFetch=globalThis.fetch;
  t.after(()=>{
    globalThis.fetch=nativeFetch;
    for(const key of ['GAS_URL','GATEWAY_SECRET','ADMIN_USER','ADMIN_PASSWORD_HASH','PETSHOP_LOCAL']) {
      if(previous[key]===undefined) delete process.env[key];
      else process.env[key]=previous[key];
    }
  });
  process.env.GAS_URL='https://script.google.com/macros/s/test/exec';
  process.env.GATEWAY_SECRET=secret;
  process.env.ADMIN_USER='teste';
  process.env.ADMIN_PASSWORD_HASH=salt.toString('hex')+':'+scryptSync(password,salt,64,{N:131072,r:8,p:1,maxmem:256*1024*1024}).toString('hex');
  delete process.env.PETSHOP_LOCAL;
  globalThis.fetch=async (_url,options)=>{
    const envelope=JSON.parse(options.body);
    return new Response(JSON.stringify(b.post(envelope.action,envelope.data,envelope.secret)));
  };
  const req=async (body,cookie,origin='https://agenda.example.test',options)=>{
    const headers={};
    let result;
    const res={setHeader:(key,value)=>{headers[key]=value;},end:body=>{result=JSON.parse(body);}};
    await handler({method:'POST',body,headers:{host:'agenda.example.test',origin,cookie,'content-type':'application/json'}},res,options);
    return {status:res.statusCode,headers,body:result};
  };
  assert.equal((await req({action:'adminRead'})).status,401);
  assert.equal((await req({action:'login',user:'teste',password},'', 'https://other.example.test')).status,403);
  assert.equal((await req({action:'login',user:'teste',password:'incorreta'})).status,401);
  const login=await req({action:'login',user:'teste',password});
  assert.equal(login.status,200);
  assert.match(login.headers['Set-Cookie'],/HttpOnly; SameSite=Strict; Max-Age=28800; Secure/);
  const cookie=login.headers['Set-Cookie'].split(';')[0];
  assert.equal((await req({action:'adminRead',month:'2028-02'},cookie)).status,200);
  const origin='https://agenda.example.test', publicOnly={publicOnly:true};
  assert.equal((await req({action:'adminRead',month:'2028-02'},cookie,origin,publicOnly)).status,403);
  assert.equal((await req({action:'availability',month:'2028-02'},null,origin,publicOnly)).status,200);
  assert.equal((await req({action:'request',key:requestKey(100),booking:example},null,origin,publicOnly)).status,200);
  assert.equal((await req({action:'adminRead',month:'2028-02'},cookie)).body.bookings[0].status,'Pendente');
  assert.equal((await req({action:'logout'},cookie)).status,200);
  assert.equal((await req({action:'adminRead',month:'2028-02'},cookie)).status,401);

  const remembered=await req({action:'login',user:'teste',password,remember:true});
  assert.match(remembered.headers['Set-Cookie'],/Max-Age=2592000/);
  const rememberedCookie=remembered.headers['Set-Cookie'].split(';')[0];
  assert.equal((await req({action:'adminRead',month:'2028-02'},rememberedCookie)).status,200);

  const tabId='a'.repeat(32);
  const temporary=await req({action:'login',user:'teste',password,remember:false,tabId});
  assert.equal(temporary.status,200);
  assert.doesNotMatch(temporary.headers['Set-Cookie'],/Max-Age|Expires/);
  const temporaryCookie=temporary.headers['Set-Cookie'].split(';')[0];
  assert.equal((await req({action:'adminRead',month:'2028-02'},temporaryCookie)).status,401);
  assert.equal((await req({action:'adminRead',month:'2028-02',tabId:'b'.repeat(32)},temporaryCookie)).status,401);
  assert.equal((await req({action:'adminRead',month:'2028-02',tabId},temporaryCookie)).status,200);
  const loggedOut=await req({action:'logout',tabId},temporaryCookie);
  assert.match(loggedOut.headers['Set-Cookie'],/Max-Age=0/);
  assert.equal((await req({action:'adminRead',month:'2028-02',tabId},temporaryCookie)).status,401);
});

test('cliente mantém disponibilidade desabilitada ao falhar conexão ou JSON',async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async()=>{throw new Error('offline');};
  await assert.rejects(readAvailability('2028-02'),/conectar/);
  globalThis.fetch=async()=>new Response('<html>indisponível</html>');
  await assert.rejects(readAvailability('2028-02'),/conectar/);
});

test('agenda começa em 2027 mesmo antes da virada e avança após dezembro',()=>{
  const b=backend();
  b.setClock('2026-12-21 10:00');
  assert.equal(agendaYear('2026-12-21 10:00'),'2027');
  assert.equal(b.post('availability',{month:'2026-12'}).reset,true);
  assert.equal(b.post('availability',{month:'2027-01'}).days['2027-01-02'].state,'available');
  const book={...example,date:'2027-01-02'};
  assert.deepEqual(b.post('request',{booking:book,key:requestKey(2027)}),{ok:true});
  b.setClock('2028-01-01 00:00');
  assert.equal(b.post('availability',{month:'2027-12'}).reset,true);
  assert.equal(b.post('availability',{month:'2028-01'}).month,'2028-01');
});
