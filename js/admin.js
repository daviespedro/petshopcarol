import {api} from './api.js';
import {agendaYear, bookingFields, localClock, SERVICES, STATUSES} from './rules.js';

const $ = selector => document.querySelector(selector);
const login = $('#login'), dashboard = $('#dashboard'), message = $('#admin-message');
const editForm = $('#edit-form'), editDialog = $('#edit-dialog');
const ruleForm = $('#rule-form'), ruleDialog = $('#rule-dialog');
const monthInput = $('#admin-month'), dayInput = $('#admin-day');
const sheetPanel = Boolean(window.google?.script?.run);
const dayNames = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
let state, edit, ruleEdit, ruleType, loadVersion=0, busy=false;
const tabStorageKey='petshop_admin_tab';
let tabId;
if (!sheetPanel) {
  try { tabId=sessionStorage.getItem(tabStorageKey) || undefined; } catch {}
}

function updateTabId(value) {
  tabId=value;
  try {
    if (value) sessionStorage.setItem(tabStorageKey,value);
    else sessionStorage.removeItem(tabStorageKey);
  } catch {}
}

const run = (action,data={}) => sheetPanel ? new Promise((resolve,reject)=>{
  google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).adminFromSheet(action,data);
}) : api(action,{tabId,...data});

function sessionError(error) {
  if(error.status!==401) return;
  updateTabId(undefined);
  state=null;
  ++loadVersion;
  dashboard.hidden=true;
  login.hidden=false;
  $('#records').replaceChildren();
  for (const modal of [editDialog,ruleDialog]) if (modal.open) modal.close();
  message.textContent=error.message;
}

function button(text,onClick,css='secondary') {
  const node=document.createElement('button');
  node.type='button';
  node.className=css;
  node.textContent=text;
  node.onclick=onClick;
  return node;
}

function line(container, value) {
  const node=document.createElement('p');
  node.textContent=value;
  container.append(node);
  return node;
}

function renderBookings() {
  if (!state) return;
  const list=$('#records');
  list.replaceChildren();
  const selected=dayInput.value;
  const pending=$('#pending-only').checked;
  const bookings=state.bookings.filter(b=>(!selected||b.date===selected)&&(!pending||b.status==='Pendente'));
  bookings.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  $('#empty').textContent=bookings.length?'':'Nenhum atendimento para este período.';
  for (const b of bookings) {
    const card=document.createElement('article');
    card.className='record';
    const heading=document.createElement('h3');
    heading.textContent=b.pet||'Atendimento incompleto';
    card.append(heading);
    line(card,[b.date.split('-').reverse().join('/'),b.time,b.status||'Em revisão'].filter(Boolean).join(' · '));
    if(b.warning) line(card,b.warning).className='error';
    line(card,[b.name,b.phone].filter(Boolean).join(' · '));
    line(card,[b.species,b.breed,b.weight?b.weight+' kg':'',b.service].filter(Boolean).join(' · '));
    if (b.id) {
      const actions=document.createElement('div');
      actions.className='actions';
      actions.append(button('Editar',()=>openEdit(b)));
      if (b.status==='Pendente') actions.append(button('Confirmar',()=>quickConfirm(b),'button'));
      card.append(actions);
    } else line(card,'Corrija esta linha na planilha para incorporá-la à agenda.');
    list.append(card);
  }
}

function renderRules() {
  $('#rule-issues').textContent=state.rules.issues.join(' ');
  for (const type of ['weekly','exceptions']) {
    const container=$('#'+type);
    container.replaceChildren();
    if(!state.rules[type].length) line(container,'Nenhuma regra cadastrada.');
    for (const r of state.rules[type]) {
      const row=document.createElement('div'), text=document.createElement('span');
      row.className='rule-row';
      const date=type==='weekly'?dayNames[r.day]:r.date.split('-').reverse().join('/')+
        (r.end&&r.end!==r.date?' a '+r.end.split('-').reverse().join('/'):'');
      text.textContent=[date,r.time==='*'?'Dia inteiro':r.time,r.capacity?'Vagas: '+r.capacity:'Bloqueado'].join(' · ');
      row.append(text,button('Editar',()=>openRule(type,r)));
      container.append(row);
    }
  }
}

async function load(quiet=false) {
  if (!monthInput.value || busy) return;
  const version=++loadVersion;
  if (!quiet) message.textContent='Consultando a planilha…';
  try {
    const result=await run('adminRead',{month:monthInput.value});
    if(version!==loadVersion) return;
    state=result;
    login.hidden=true;
    dashboard.hidden=false;
    renderBookings();
    if (!quiet || document.activeElement?.closest('.rules-grid')===null) renderRules();
    if (!quiet) message.textContent='Agenda atualizada.';
  } catch(error) {
    if(version!==loadVersion) return;
    if(error.status===401) {
      sessionError(error);
      if(quiet) message.textContent='';
    } else if (!quiet || !state) {
      if (!sheetPanel && !state) login.hidden=false;
      message.textContent=error.message;
    }
  }
}

function openEdit(b) {
  edit=b;
  editForm.reset();
  for (const key of ['date','time','name','pet','species','breed','weight','service','phone','status']) {
    const value=b?.[key] || (key==='status'?'Pendente':key==='date'?(dayInput.value||monthInput.value+'-01'):'');
    editForm.elements[key].value=value;
  }
  editForm.querySelector('.dialog-status').textContent=b?.warning || '';
  editDialog.showModal();
}

async function saveBooking(booking,status,current) {
  return run('adminSave',{booking,status,id:current?.id,revision:current?.revision});
}

async function mutate(action, form, modal, success, reload = true) {
  if(busy) return;
  ++loadVersion;
  busy=true;
  const notice=form?.querySelector('.dialog-status') || message;
  const controls=form ? [...form.querySelectorAll('button')] : [];
  for (const control of controls) control.disabled=true;
  notice.textContent='Salvando na planilha…';
  try {
    const result=await action();
    if(modal) modal.close();
    success?.(result);
    busy=false;
    if(reload) await load();
    message.textContent='Alteração salva na planilha.';
  } catch(error) {
    notice.textContent=error.message;
    sessionError(error);
  } finally {
    busy=false;
    for (const control of controls) control.disabled=false;
  }
}

function quickConfirm(b) {
  if(!window.confirm('Confirmar o atendimento de '+b.pet+' em '+b.time+'?')) return;
  mutate(()=>saveBooking(bookingFields(b),'Confirmado',b));
}

function syncRuleForm() {
  const weekly=ruleType==='weekly', allDay=!weekly&&ruleForm.elements.allDay.checked;
  $('#rule-weekday').hidden=!weekly;
  $('#rule-date').hidden=$('#rule-end').hidden=$('#all-day').hidden=weekly;
  $('#rule-time').hidden=$('#rule-capacity').hidden=allDay;
  ruleForm.elements.date.required=!weekly;
  ruleForm.elements.time.required=ruleForm.elements.capacity.required=!allDay;
  ruleForm.elements.capacity.min=weekly?1:0;
}

function openRule(type, record) {
  ruleType=type;
  ruleEdit=record;
  ruleForm.reset();
  $('#rule-title').textContent=type==='weekly'?'Horário semanal':'Exceção de funcionamento';
  ruleForm.elements.day.value=record?.day??0;
  ruleForm.elements.date.value=record?.date||dayInput.value||'';
  ruleForm.elements.end.value=record?.end||'';
  ruleForm.elements.allDay.checked=record?.time==='*';
  ruleForm.elements.time.value=record?.time==='*'?'':record?.time||'';
  ruleForm.elements.capacity.value=record?.capacity??(type==='weekly'?1:0);
  $('#remove-rule').hidden=!record;
  ruleForm.querySelector('.dialog-status').textContent='';
  syncRuleForm();
  ruleDialog.showModal();
}

function saveRule(remove) {
  if(remove&&!window.confirm('Remover esta regra?')) return;
  const rule=Object.fromEntries(new FormData(ruleForm));
  if(ruleType==='exceptions'&&rule.allDay) {rule.time='*';rule.capacity='0';}
  mutate(()=>run('adminRule',{type:ruleType,row:ruleEdit?.row,revision:ruleEdit?.revision,rule,remove}),ruleForm,ruleDialog);
}

editForm.onsubmit=event=>{
  event.preventDefault();
  const raw=Object.fromEntries(new FormData(editForm));
  mutate(()=>saveBooking(bookingFields(raw),raw.status,edit),editForm,editDialog,()=>{
    monthInput.value=raw.date.slice(0,7);
    if(dayInput.value) dayInput.value=raw.date;
  });
};
ruleForm.onsubmit=event=>{event.preventDefault();saveRule(false);};
ruleForm.elements.allDay.onchange=syncRuleForm;
$('#remove-rule').onclick=()=>saveRule(true);
for (const el of document.querySelectorAll('[data-new-rule]')) el.onclick=()=>openRule(el.dataset.newRule);
for (const modal of [editDialog,ruleDialog]) {
  modal.querySelector('[data-close]').onclick=()=>{if(!busy) modal.close();};
  modal.oncancel=event=>{if(busy) event.preventDefault();};
}
$('#new-booking').onclick=()=>openEdit();
$('#admin-refresh').onclick=()=>load();
$('#pending-only').onchange=renderBookings;
monthInput.onchange=()=>{dayInput.value='';load();};
dayInput.onchange=()=>{
  if(dayInput.value&&dayInput.value.slice(0,7)!==monthInput.value) {monthInput.value=dayInput.value.slice(0,7);load();}
  else renderBookings();
};
login.onsubmit=async event=>{
  event.preventDefault();
  if(busy) return;
  busy=true;
  const submit=login.querySelector('button');
  submit.disabled=true;
  message.textContent='Verificando acesso…';
  try {
    const {user,password}=Object.fromEntries(new FormData(login));
    const remember=login.elements.remember.checked;
    const nextTabId=remember ? undefined : Array.from(crypto.getRandomValues(new Uint8Array(16)),
      byte=>byte.toString(16).padStart(2,'0')).join('');
    await run('login',{user,password,remember,tabId:nextTabId});
    updateTabId(nextTabId);
    login.elements.password.value='';
    busy=false;
    await load();
  } catch(error) {message.textContent=error.message;}
  finally {busy=false;submit.disabled=false;}
};
$('#logout').onclick=async()=>{
  if(busy) return;
  ++loadVersion;
  busy=true;
  const closingTabId=tabId;
  updateTabId(undefined);
  state=null;
  dashboard.hidden=true;
  login.hidden=false;
  $('#records').replaceChildren();
  $('#weekly').replaceChildren();
  $('#exceptions').replaceChildren();
  edit=null;
  editForm.reset();
  message.textContent='Encerrando sessão…';
  try {
    await run('logout',{tabId:closingTabId});
    message.textContent='Sessão encerrada.';
  } catch(error) {
    message.textContent=error.status===401?'Sessão encerrada.':error.message;
  } finally {busy=false;}
};

editForm.elements.service.add(new Option('Selecione',''));
for(const service of SERVICES) editForm.elements.service.add(new Option(service));
for(const status of STATUSES) editForm.elements.status.add(new Option(status));
dayNames.forEach((name,index)=>ruleForm.elements.day.add(new Option(name,String(index))));
const today = localClock().slice(0,10);
const year = agendaYear(today);
monthInput.value = today.startsWith(year) ? today.slice(0,7) : year+'-01';
$('#back-site').hidden=$('#logout').hidden=sheetPanel;
load(true);
setInterval(()=>{if(!document.hidden&&!dashboard.hidden&&!editDialog.open&&!ruleDialog.open) load(true);},30000);
