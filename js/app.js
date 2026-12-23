import {agendaYear, bookingFields, dateKey, daysInMonth, localClock, NORMAL, OPEN_DAYS, SERVICES, TIME, weekday} from './rules.js';
import {labelDate, whatsappUrl} from './calendar.js';
import {api, readAvailability} from './api.js';
import {config, preview, homologation} from './config.js';
import {galeria} from './data/galeria.js';

const $ = selector => document.querySelector(selector);
const status = $('#sync-status'), dialog = $('#booking-dialog'), form = $('#booking-form');
const testMode = preview || homologation;
const monthFormat = new Intl.DateTimeFormat('pt-BR',{month:'long', year:'numeric',timeZone:'UTC'});
const dayNames = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const businessPhone = /^(55)\d{10,11}$/.test(config.whatsapp) ? config.whatsapp : '';
const bookingsEnabled = testMode || (config.publicBooking && Boolean(businessPhone));
let today = localClock().slice(0,10), year = agendaYear(today);
let month = today.startsWith(year) ? today.slice(0,7) : year+'-01';
let day = month === today.slice(0,7) ? today : dateKey(month,1);
let days = {}, verified = false, loading = false, refreshVersion = 0, lastSync = 0;
let serverOffset = 0;
const businessClock = () => localClock(new Date(Date.now()+serverOffset));
let selectedTime = '', requestKey = '', submitting = false, registered = false;

const monthLabel = value => monthFormat.format(new Date(value+'-01T12:00:00Z'));
const monthKey = value => year+'-'+String(value).padStart(2,'0');
const states = {available:'disponível',unavailable:'indisponível',blocked:'bloqueado',past:'passado'};

function renderCalendar() {
  const calendar = $('#calendar');
  const focusedDay = document.activeElement?.dataset.date;
  calendar.replaceChildren();
  const start = weekday(dateKey(month,1));
  for (let i=0;i<start;i++) calendar.append(document.createElement('span'));
  for (let value=1;value<=daysInMonth(month);value++) {
    const date = dateKey(month,value), state = days[date]?.state || (date < today ? 'past' : 'unavailable');
    const button = document.createElement('button');
    button.type='button';
    button.textContent=String(value).padStart(2,'0');
    button.dataset.date=date;
    const available=verified && state==='available' && date>=today;
    const selected=available && date===day;
    button.className='day agenda-choice '+(selected?'selected':available?'available':state==='blocked'?'blocked':'unavailable');
    button.disabled=!available;
    button.setAttribute('aria-label',labelDate(date)+', '+(verified||date<today?states[state]:'disponibilidade não verificada'));
    button.setAttribute('aria-pressed',String(selected));
    button.onclick=()=>{day=date;selectedTime='';renderCalendar();renderSlots();};
    calendar.append(button);
    if (date === focusedDay) button.focus({preventScroll:true});
  }
  $('#month-title').textContent=monthLabel(month);
  calendar.setAttribute('aria-label',monthLabel(month));
  $('#prev').disabled=month.endsWith('-01');
  $('#next').disabled=month.endsWith('-12');
  const picker = $('#month-select');
  if (calendar.dataset.month!==month) {
    calendar.dataset.month=month;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      calendar.animate?.([{opacity:.45,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:210,easing:'ease-out'});
    }
  }
  if (picker.options[0]?.value !== monthKey(1)) {
    picker.replaceChildren(...Array.from({length:12},(_,i)=>new Option(monthLabel(monthKey(i+1)),monthKey(i+1))));
  }
  picker.value=month;
}

function renderSlots() {
  $('#selected-date').textContent=labelDate(day);
  $('.times-panel').setAttribute('aria-busy',String(loading));
  $('#refresh').disabled=loading;
  const container=$('#slots');
  container.replaceChildren();
  const list = verified ? days[day]?.slots || [] : [];
  $('#time-legend').hidden=!list.length;
  if (verified && !list.length) {
    const empty = document.createElement('p');
    empty.textContent = days[day]?.state === 'blocked' ? 'Atendimento bloqueado nessa data.' : 'Sem atendimento nessa data.';
    container.append(empty);
  }
  for (const slot of list) {
    const button=document.createElement('button');
    const past = day+' '+slot.time <= businessClock();
    button.type='button';
    button.textContent=slot.time;
    const available=slot.state==='available' && !past;
    const selected=available && slot.time===selectedTime;
    button.className='slot agenda-choice '+(selected?'selected':available?'available':'unavailable');
    button.disabled=loading||!available||(!businessPhone&&!testMode);
    button.setAttribute('aria-label',slot.time+', '+(past||slot.state==='past'?'passado':slot.state==='busy'?'ocupado':'disponível'));
    button.setAttribute('aria-pressed',String(selected));
    button.onclick=()=>{
      selectedTime=slot.time;
      requestKey=Array.from(crypto.getRandomValues(new Uint8Array(18)),byte=>byte.toString(16).padStart(2,'0')).join('');
      registered=false;
      renderSlots();
      $('#booking-summary').textContent=labelDate(day)+' de '+day.slice(0,4)+' · '+slot.time;
      $('#form-status').textContent='';
      $('#whatsapp-ready').hidden=true;
      $('#preview-message').hidden=true;
      $('.submit-button').hidden=false;
      for (const field of form.elements) if (field.name) field.disabled=false;
      dialog.showModal();
    };
    container.append(button);
  }
}

function selectMonth(value) {
  month=value;
  day=month===today.slice(0,7)?today:dateKey(month,1);
  days={};
  verified=false;
  selectedTime='';
  renderCalendar();
  refresh();
}

function showOperating(daysOpen, initial = false) {
  if (!daysOpen.length && !config.opens && !config.closes) {$('#funcionamento').hidden=true;return;}
  $('#funcionamento').hidden=false;
  $('#operating-days').textContent=daysOpen.map(day => dayNames[day]).join(' · ');
  const times=$('#operating-times');
  if (config.opens && config.closes) times.textContent=config.opens+' às '+config.closes;
  else if (initial) times.textContent='Horários iniciais · '+NORMAL.join(' · ');
  else times.textContent='Consulte a agenda para os horários e exceções por data.';
  times.hidden=false;
}

async function refresh() {
  const version=++refreshVersion;
  const requestedMonth=month;
  const currentDate=businessClock().slice(0,10);
  $('#year').textContent=currentDate.slice(0,4);
  if (agendaYear(currentDate)!==year) {
    today=currentDate;
    year=agendaYear(today);
    selectMonth(today.startsWith(year)?today.slice(0,7):year+'-01');
    return;
  }
  today=currentDate;
  if (month===today.slice(0,7) && day<today && !dialog.open) day=today;
  loading=true;
  status.textContent='Consultando a agenda…';
  status.classList.remove('error');
  renderSlots();
  try {
    const result=await readAvailability(requestedMonth);
    if(version!==refreshVersion) return;
    if (result.reset) {
      if (!/^20\d{2}-\d{2}-\d{2}$/.test(result.today)) throw new Error('Data da agenda inválida.');
      if (agendaYear(result.today)===requestedMonth.slice(0,4)) throw new Error('Data da agenda inválida.');
      serverOffset=Date.parse(result.today+'T12:00:00-03:00')-Date.now();
      today=result.today;
      year=agendaYear(today);
      selectMonth(today.startsWith(year)?today.slice(0,7):year+'-01');
      return;
    }
    if (result.month!==requestedMonth || !result.days || !Array.isArray(result.operatingDays) ||
        !Object.values(result.days).every(entry=>entry && Array.isArray(entry.slots) &&
          entry.slots.every(slot=>TIME.test(slot?.time) && ['past','available','busy'].includes(slot.state)))) {
      throw new Error('A agenda retornou dados inválidos.');
    }
    days=result.days;
    verified=true;
    lastSync=Date.now();
    status.textContent=preview ? 'Agenda de demonstração · horários de exemplo' : (homologation || businessPhone)?
      'Atualizado às '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'})+
        ' · atualização automática':
      'Horários consultados. O agendamento será habilitado após a configuração do WhatsApp.';
    showOperating(result.operatingDays);
  } catch(error) {
    if(version!==refreshVersion) return;
    verified=false;
    days={};
    status.textContent=error.message;
    status.classList.add('error');
  } finally {
    if(version===refreshVersion) {
      loading=false;
      renderCalendar();
      renderSlots();
    }
  }
}

form.elements.service.addEventListener('change',()=>{
  const selection=$('#service-selection');
  selection.hidden=!form.elements.service.value;
  selection.textContent=selection.hidden?'':'Serviço escolhido: '+form.elements.service.value;
});

form.addEventListener('submit',async event=>{
  event.preventDefault();
  if (submitting||registered||!selectedTime||(!businessPhone&&!testMode)) return;
  const message=$('#form-status'), submit=$('.submit-button');
  let success=false;
  try {
    const fields=Object.fromEntries(new FormData(form));
    const booking=bookingFields({...fields,date:day,time:selectedTime});
    const messageDetails={...booking,notes:fields.notes.trim().slice(0,500)};
    submitting=true;
    submit.disabled=true;
    message.textContent='Registrando a solicitação…';
    await api('request',{key:requestKey,booking:preview ? {date:booking.date,time:booking.time} : booking});
    registered=true;
    success=true;
    const link=$('#whatsapp-ready');
    if (!testMode) link.href=whatsappUrl(businessPhone,messageDetails);
    link.hidden=testMode;
    submit.hidden=true;
    for (const field of form.elements) if (field.name) field.disabled=true;
    if (testMode) {
      const sample=$('#preview-message');
      sample.textContent=new URL(whatsappUrl('',messageDetails)).searchParams.get('text');
      sample.hidden=false;
      message.textContent=homologation ? 'Solicitação de teste gravada na planilha como pendente. Confira a mensagem de exemplo.' :
        'Solicitação simulada. Confira a mensagem que seria aberta no WhatsApp.';
      sample.focus();
    } else {
      message.textContent='Solicitação registrada como pendente. Envie a mensagem no WhatsApp e aguarde a confirmação.';
      link.focus();
      // A navegação na mesma aba evita o bloqueio de pop-up após gravar o pedido.
      window.location.assign(link.href);
    }
  } catch(error) {
    message.textContent=error.message;
  } finally {
    submitting=false;
    submit.disabled=false;
    if(success) refresh();
  }
});

for (const modal of document.querySelectorAll('dialog')) {
  modal.querySelector('.close-dialog').onclick=()=>{if(!submitting || modal!==dialog) modal.close();};
}
dialog.addEventListener('cancel',event=>{if(submitting) event.preventDefault();});
dialog.addEventListener('close',()=>{
  const prior=selectedTime;
  selectedTime='';
  renderSlots();
  const slot=[...$('#slots').querySelectorAll('button')].find(button=>button.textContent===prior&&!button.disabled);
  (slot || $('#refresh')).focus({preventScroll:true});
});
$('#privacy-open').onclick=()=>$('#privacy').showModal();
$('#refresh').onclick=refresh;
$('#prev').onclick=()=>selectMonth(monthKey(Number(month.slice(5))-1));
$('#next').onclick=()=>selectMonth(monthKey(Number(month.slice(5))+1));
$('#month-select').onchange=event=>selectMonth(event.target.value);

const serviceLooks = [
  {icon:'bath', description:'Banho e tosa no mesmo atendimento para renovar o visual.'},
  {icon:'bottle', description:'Banho com hidratação para cuidar da maciez dos pelos.'},
  {icon:'scissors', description:'Corte completo para manter a pelagem aparada e alinhada.'},
  {icon:'sparkle', description:'Tosa nas áreas de higiene, como patas e região íntima.'},
  {icon:'dog', description:'Acabamento que respeita o estilo de corte da raça.'},
  {icon:'brush', description:'Banho, corte e hidratação reunidos no mesmo atendimento.'}
];

function petIcon(name) {
  const namespace='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(namespace,'svg'), use=document.createElementNS(namespace,'use');
  svg.classList.add('pet-icon');
  svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','assets/pet-spa/icons.svg#'+name);
  svg.append(use);
  return svg;
}

function validPhoto(path) {
  return /^assets\/[\w./-]+\.(webp|avif|jpg|jpeg|png)$/i.test(path || '') && !path.includes('..');
}

function replaceIllustration(image, caption, path, alt) {
  if (!validPhoto(path)) return;
  const custom = new Image();
  custom.onload=()=>{
    image.src=path;
    image.alt=alt || image.alt;
    image.classList.add('real-photo');
    caption.hidden=true;
  };
  custom.src=path;
}

function configureGallery() {
  const lightbox=$('#gallery-lightbox'), photo=$('#gallery-lightbox-photo');
  const template=$('#gallery-card'), grid=$('#gallery-grid');
  let current=0, opener;

  function showPhoto(index) {
    current=(index+galeria.length)%galeria.length;
    const pet=galeria[current];
    photo.alt=pet.alt;
    photo.src=pet.imagem;
    $('#gallery-lightbox-title').textContent=pet.nomePet;
    $('#gallery-lightbox-caption').textContent=pet.servico+(pet.ilustrativa?' · Foto ilustrativa':'');
  }

  galeria.forEach((pet,index)=>{
    const card=template.content.cloneNode(true);
    card.querySelector('li').id='pet-'+pet.id;
    const image=card.querySelector('img');
    image.src=pet.imagem;
    image.alt=pet.alt;
    card.querySelector('.gallery-pet').textContent=pet.nomePet;
    card.querySelector('.gallery-service').textContent=pet.servico;
    const trigger=card.querySelector('button');
    trigger.onclick=()=>{
      opener=trigger;
      showPhoto(index);
      lightbox.showModal();
    };
    grid.append(card);
  });

  $('#gallery-examples').hidden=!galeria.some(pet=>pet.ilustrativa);
  for(const [selector,offset] of [['.gallery-prev',-1],['.gallery-next',1]]) {
    const button=lightbox.querySelector(selector);
    button.hidden=galeria.length<2;
    button.onclick=()=>showPhoto(current+offset);
  }
  lightbox.addEventListener('click',event=>{if(event.target===lightbox) lightbox.close();});
  lightbox.addEventListener('close',()=>opener?.focus());
  lightbox.addEventListener('keydown',event=>{
    if (galeria.length<2 || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    showPhoto(current+(event.key==='ArrowLeft'?-1:1));
  });
}

function configureLocation(links) {
  const address=config.address.trim();
  const destination=encodeURIComponent(address);
  const mapDirections=/^https:\/\/(www\.google\.com\/maps(?:[/?]|$)|maps\.google\.com[/?]|maps\.app\.goo\.gl\/)/.test(config.mapsDirections)
    ? config.mapsDirections : '';
  const configuredEmbed=/^https:\/\/www\.google\.com\/maps\/embed\?/.test(config.mapsEmbed) ? config.mapsEmbed : '';
  const embed=configuredEmbed || (address ? 'https://www.google.com/maps?q='+destination+'&output=embed' : '');
  links('#directions',mapDirections || (address ? 'https://www.google.com/maps/search/?api=1&query='+destination : ''));
  if (embed) {
    $('#map').src=embed;
    $('.contact-map').hidden=false;
  }
  $('#contact-whatsapp').hidden=!businessPhone;
  $('#contact-phone').textContent=businessPhone.replace(/^55(\d{2})(\d{4,5})(\d{4})$/,'($1) $2-$3');
  if (!address) return Boolean(embed || mapDirections);

  const addressText=$('#address'), copy=$('#copy-address'), feedback=$('#copy-address-status');
  addressText.textContent=address;
  $('#contact-address').hidden=copy.hidden=false;
  let clearFeedback;
  copy.onclick=async()=>{
    clearTimeout(clearFeedback);
    try {
      await navigator.clipboard.writeText(address);
      feedback.textContent='Endereço copiado!';
    } catch {
      const selection=window.getSelection();
      const range=document.createRange();
      range.selectNodeContents(addressText);
      selection?.removeAllRanges();
      selection?.addRange(range);
      feedback.textContent='Copie o endereço selecionado acima.';
    }
    clearFeedback=setTimeout(()=>{feedback.textContent='';},3000);
  };
  return true;
}

function configureSite() {
  for (const [index,service] of SERVICES.entries()) {
    const {icon,description}=serviceLooks[index];
    const item=document.createElement('article'), title=document.createElement('h3');
    const detail=document.createElement('p'), action=document.createElement('a'), illustration=document.createElement('div');
    title.textContent=service;
    detail.textContent=description;
    illustration.className='service-illustration';
    illustration.append(petIcon(icon));
    const photo=config.photos.services?.[service];
    if (validPhoto(photo)) {
      const img=document.createElement('img');
      img.loading='lazy';
      img.alt='';
      img.src=photo;
      img.onerror=()=>img.remove();
      illustration.append(img);
    }
    item.className='service-card service-'+icon;
    action.className='service-book';
    action.href='#agenda';
    action.setAttribute('aria-label','Agendar '+service.toLowerCase());
    action.append('Agendar serviço',petIcon('arrow'));
    action.addEventListener('click',()=>{
      form.elements.service.value=service;
      const selection=$('#service-selection');
      selection.textContent='Serviço escolhido: '+service;
      selection.hidden=false;
      $('#agenda-title').focus({preventScroll:true});
    });
    item.append(illustration,title,detail);
    if (bookingsEnabled) item.append(action);
    $('#service-list').append(item);
    form.elements.service.add(new Option(service));
  }
  const links = (selector, url) => {
    if (!url) return;
    for (const link of document.querySelectorAll(selector)) {link.href=url;link.hidden=false;}
  };
  links('[data-whatsapp]',businessPhone?'https://wa.me/'+businessPhone:'');
  const instagram=/^https:\/\/(www\.)?instagram\.com\/[\w.]+\/?$/.test(config.instagram)?config.instagram:'';
  links('[data-instagram]',instagram);
  const hasLocation=configureLocation(links);
  $('#contato').hidden=$('#nav-contact').hidden=!hasLocation&&!businessPhone&&!instagram;
  if (config.name) {
    for (const brand of document.querySelectorAll('[data-brand]')) brand.textContent=config.name;
    $('#hero-title').textContent=config.name;
  }
  if (config.slogan) $('#hero-text').textContent=config.slogan;
  replaceIllustration($('#hero-photo'),$('#hero-caption'),config.photos.hero,config.photos.heroAlt);
  replaceIllustration($('#care-photo'),$('#care-caption'),config.photos.care,config.photos.careAlt);
  $('#year').textContent=today.slice(0,4);
  $('.booking-grid').hidden=!bookingsEnabled;
  if (bookingsEnabled && !testMode) $('.submit-button').textContent='Solicitar agendamento pelo WhatsApp';
  $('#agenda-reassurance').hidden=!bookingsEnabled;
  $('#agenda-coming-soon').hidden=bookingsEnabled;
  if (!bookingsEnabled) {
    $('#agenda-title').textContent='Agendamentos';
    const heroAction=$('.hero-book');
    heroAction.href='#servicos';
    heroAction.replaceChildren('Conhecer os serviços',petIcon('arrow'));
    const navAction=$('.nav-book');
    navAction.replaceChildren(petIcon('calendar'),' Agenda');
    const hoursAction=$('#funcionamento a[href="#agenda"]');
    hoursAction.replaceChildren('Sobre os agendamentos',petIcon('arrow'));
    $('.footer a[href="/admin.html"]').hidden=true;
  }
  const banner=$('#preview-banner');
  banner.hidden=!testMode;
  if (homologation) {
    banner.textContent='Teste conectado ao Google Sheets · Preencha com dados fictícios.';
    $('#agenda-reassurance').textContent='A solicitação de teste fica pendente na planilha.';
    $('.privacy-note').textContent='Use dados fictícios. A solicitação será gravada na planilha de teste e o WhatsApp não será aberto.';
    $('.footer a[href="/admin.html"]').hidden=true;
  }
  if (preview) $('.privacy-note').textContent='Use dados fictícios. A prévia não grava dados pessoais e não abre o WhatsApp.';
  showOperating(OPEN_DAYS,true);
}

const menu=$('.menu-toggle'), nav=$('#site-nav');
function closeMenu() {menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-label','Abrir menu');nav.classList.remove('open');}
menu.onclick=()=>{
  const open=!nav.classList.contains('open');
  if (!open) {closeMenu();return;}
  menu.setAttribute('aria-expanded','true');
  menu.setAttribute('aria-label','Fechar menu');
  nav.classList.add('open');
};
document.addEventListener('keydown',event=>{if(event.key==='Escape' && nav.classList.contains('open')) {closeMenu();menu.focus();}});
for (const link of document.querySelectorAll('.site-header a')) link.addEventListener('click',closeMenu);
document.addEventListener('click',event=>{
  if (nav.classList.contains('open') && !event.target.closest('.site-header')) closeMenu();
});

configureSite();
configureGallery();
const contact = $('.floating-contact');
if (!contact.hidden) {
  const visible = new Set();
  const contactObserver = new IntersectionObserver(entries=>{
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    document.body.classList.toggle('contact-obstructed',visible.size > 0);
  });
  for (const section of document.querySelectorAll('#agenda,#galeria,#contato,.footer')) contactObserver.observe(section);
}
const navLinks=[...document.querySelectorAll('[data-nav]:not([hidden])')];
function activeSection() {
  let current=navLinks[0];
  for (const link of navLinks) if ($(link.hash).getBoundingClientRect().top<=145) current=link;
  for (const link of navLinks) {
    if(link===current) link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll',activeSection,{passive:true});
activeSection();
if (bookingsEnabled) {
  renderCalendar();
  refresh();
  setInterval(()=>{if(!document.hidden&&!loading)refresh();},config.refreshMs);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastSync>10000)refresh();});
  window.addEventListener('online',refresh);
  window.addEventListener('offline',()=>{
    ++refreshVersion;
    verified=false;
    loading=false;
    days={};
    status.textContent='Você está sem conexão. Reconecte para consultar os horários.';
    status.classList.add('error');
    renderCalendar();
    renderSlots();
  });
}
