import {createServer} from 'node:http';
import {networkInterfaces} from 'node:os';
import {readFile} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
import handler from './api/agenda.js';
import {agendaYear,dateKey,daysInMonth,localClock,MONTH,NORMAL,OPEN_DAYS,scheduleFor,validDate} from './js/rules.js';
import './build.mjs';

const demo = process.argv.includes('--demo');
const homologation = process.argv.includes('--homologacao');
const lan = (demo || homologation) && process.argv.includes('--lan');
if (demo && homologation) throw new Error('Escolha demonstração ou homologação.');
if (homologation && (!process.env.GAS_URL || !process.env.GATEWAY_SECRET)) {
  throw new Error('Configure GAS_URL e GATEWAY_SECRET para usar a homologação.');
}
process.env.PETSHOP_LOCAL = '1';
const root = resolve('dist');
const types = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',
  webp:'image/webp',jpg:'image/jpeg',png:'image/png',svg:'image/svg+xml'};
const operatingDays = OPEN_DAYS;
const weekly = operatingDays.flatMap(day=>NORMAL.map(time=>({day,time,capacity:1})));

function demoDays(month,clock) {
  const year = agendaYear(clock);
  const exceptions = [{date:year+'-01-03',time:'*',capacity:0}];
  const days = {};
  for (let d=1; d<=daysInMonth(month); d++) {
    const date = dateKey(month,d);
    const {slots,blocked} = scheduleFor(date,weekly,exceptions);
    if (date < clock.slice(0,10)) {days[date]={state:'past',slots:[]};continue;}
    const times=[...slots.keys()].map(time=>({time,state:date+' '+time <= clock ? 'past' :
      date===year+'-01-02' && time==='09:30' ? 'busy' : 'available'}));
    days[date]={state:times.some(s=>s.state==='available')?'available':blocked?'blocked':'unavailable',slots:times};
  }
  return days;
}

async function demoApi(req,res) {
  const send=(status,value)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value));
  if (req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host) return send(403,{ok:false,error:'Origem inválida.'});
  let raw='';
  try {
    for await (const chunk of req) {
      raw+=chunk;
      if (raw.length>2000) return send(400,{ok:false,error:'Dados de demonstração inválidos.'});
    }
    const {action,month,booking,key}=JSON.parse(raw);
    const clock=localClock(), today=clock.slice(0,10), year=agendaYear(clock);
    if (action==='availability') {
      if (!MONTH.test(month||'') || !month.startsWith(year)) return send(200,{ok:true,today,reset:true});
      return send(200,{ok:true,today,month,days:demoDays(month,clock),operatingDays});
    }
    if (action==='request') {
      const {date,time}=booking||{};
      if (!validDate(date) || !date.startsWith(year) || !/^[0-9a-f-]{36}$/.test(key||'') ||
          !demoDays(date.slice(0,7),clock)[date]?.slots.some(slot=>slot.time===time&&slot.state==='available')) {
        return send(400,{ok:false,error:'Escolha outro horário de demonstração.'});
      }
      return send(200,{ok:true});
    }
    return send(403,{ok:false,error:'O painel usa credenciais próprias e fica fora da demonstração.'});
  } catch {
    return send(400,{ok:false,error:'Dados de demonstração inválidos.'});
  }
}

createServer(async (req,res) => {
  const {pathname} = new URL(req.url,'http://localhost');
  if (pathname === '/api/agenda') return demo ? demoApi(req,res) : handler(req,res,{publicOnly:homologation});
  const file = resolve(root,'.'+(pathname === '/' ? '/index.html' : pathname));
  try {
    if (!file.startsWith(root+sep) || (homologation && pathname==='/admin.html')) throw new Error('Rota inválida.');
    let content = await readFile(file);
    if (demo && pathname==='/js/config.js') content=content.toString().replace('export const preview = false;','export const preview = true;');
    if (homologation && pathname==='/js/config.js') content=content.toString().replace('export const homologation = false;','export const homologation = true;');
    res.setHeader('Content-Type',types[file.split('.').pop()] || 'application/octet-stream');
    res.setHeader('Cache-Control','no-store');
    res.end(content);
  } catch {
    res.writeHead(404).end('Página indisponível.');
  }
}).listen(Number(process.env.PORT || (homologation ? 4175 : demo ? 4174 : 4173)),lan?'0.0.0.0':'127.0.0.1',function() {
  const {port}=this.address();
  console.log('Mac: http://127.0.0.1:'+port);
  if (lan) {
    for (const ip of Object.values(networkInterfaces()).flat()) {
      if (ip.family==='IPv4' && !ip.internal && !ip.address.startsWith('169.254.')) console.log('Wi-Fi: http://'+ip.address+':'+port);
    }
  }
});
