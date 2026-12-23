const props_ = () => PropertiesService.getScriptProperties();

function withLock_(run) {
  const lock = LockService.getScriptLock();
  lock.waitLock(12000);
  try {
    const result = run();
    SpreadsheetApp.flush();
    return result;
  } finally { lock.releaseLock(); }
}

function requireAdmin_() {
  const email = Session.getActiveUser().getEmail().toLowerCase();
  const admins = ['ADMIN_EMAIL','ADMIN_EMAILS'].flatMap(key => (props_().getProperty(key) || '').toLowerCase().split(','));
  if (!email || !admins.some(value => value.trim() === email)) throw new Error('Use uma conta Google autorizada.');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Agenda').addItem('Abrir agenda','abrirAgenda').addToUi();
}

function abrirAgenda() {
  requireAdmin_();
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutputFromFile('Admin').setWidth(840).setHeight(680), 'Agenda');
}

function configurarAgenda() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const email = Session.getActiveUser().getEmail().toLowerCase();
  if (!ss || !email) throw new Error('Abra o Apps Script pela nova planilha privada.');
  if (props_().getProperty('ADMIN_EMAIL')) requireAdmin_();
  if (props_().getProperty('SHEET_ID') && props_().getProperty('SHEET_ID') !== ss.getId()) throw new Error('Planilha incorreta.');
  withLock_(() => {
    ss.setSpreadsheetTimeZone('America/Sao_Paulo');
    ss.setSpreadsheetLocale('pt_BR');
    for (const [name, headers] of Object.entries(HEADERS_)) {
      const existing = ss.getSheetByName(name);
      const sheet = existing || ss.insertSheet(name);
      if (sheet.getLastRow()) {
        if (sheet.getRange(1,1,1,headers.length).getDisplayValues()[0].join('|') !== headers.join('|')) {
          throw new Error('Cabeçalho inesperado em ' + name + '. Use uma planilha nova.');
        }
      } else {
        sheet.getRange(1,1,1,headers.length).setValues([headers]);
        if (name === 'Semana') {
          const rows = OPEN_DAYS.flatMap(day => NORMAL.map(time => [String(day), time, '1']));
          sheet.getRange(2,1,rows.length,3).setValues(rows);
        }
      }
      prepararAba_(sheet,name,headers.length,email);
    }
    props_().setProperties({SHEET_ID:ss.getId(), ADMIN_EMAIL:props_().getProperty('ADMIN_EMAIL') || email});
    if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'processarEdicao_')) {
      ScriptApp.newTrigger('processarEdicao_').forSpreadsheet(ss).onEdit().create();
    }
  });
}

function prepararAba_(sheet,name,width,email) {
  if (sheet.getDeveloperMetadata().some(entry => entry.getKey() === 'AGENDA_LAYOUT')) return;
  const maxRows=sheet.getMaxRows();
  const header=sheet.getRange(1,1,1,width);
  const data=sheet.getRange(2,1,maxRows-1,width);
  const table=sheet.getRange(1,1,maxRows,width);
  sheet.setHiddenGridlines(true);
  sheet.setFrozenRows(1);
  sheet.setTabColor(name==='Agenda'?PALETTE_.wine:name==='Semana'?PALETTE_.berry:PALETTE_.blush);
  SHEET_WIDTHS_[name].forEach((pixels,index)=>sheet.setColumnWidth(index+1,pixels));
  sheet.setRowHeight(1,42);
  sheet.setRowHeights(2,maxRows-1,28);
  if (!sheet.getBandings().length) {
    table.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY,true,false)
      .setHeaderRowColor(PALETTE_.wine).setFirstRowColor(PALETTE_.white).setSecondRowColor(PALETTE_.mist);
  }
  header.setBackground(PALETTE_.wine).setFontColor(PALETTE_.white).setFontWeight('bold')
    .setFontSize(11).setVerticalAlignment('middle').setWrap(true);
  data.setFontColor(PALETTE_.ink).setFontSize(10).setVerticalAlignment('middle').setNumberFormat('@');
  const validation=(column,options)=>sheet.getRange(2,column,maxRows-1,1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(options,true).setAllowInvalid(false).build()
  );
  if (name==='Agenda') {
    sheet.setFrozenColumns(1);
    validation(3,STATUSES);
    validation(6,['Cachorro','Gato']);
    validation(9,SERVICES);
    const helperSize=SERVICES.length+1;
    if (sheet.getMaxColumns()>=21) {
      const helper=sheet.getRange(1,21,helperSize,1);
      const values=helper.getDisplayValues().flat();
      if (values[0]==='Serviços (lista de seleção)' && SERVICES.every((service,index)=>values[index+1]===service)) {
        // A lista nativa do Sheets substitui a referência usada pelo arquivo Excel.
        helper.clearContent();
      }
    }
    sheet.getRange('C2:C').setBackground(PALETTE_.blush);
    sheet.getRange('H2:H').setNumberFormat('0.########');
    sheet.getRange('C1').setNote('Escolha um status e acompanhe o resultado na coluna Status.');
    sheet.getRange('K1').setNote('Status validado pela agenda. Se houver problema, consulte Aviso.');
    sheet.getRange('L2:L').setWrap(true);
    const protection=sheet.getRange('K:R').protect().setDescription('Status e campos mantidos pela agenda');
    protection.addEditor(email);
    const others=protection.getEditors().filter(user=>user.getEmail().toLowerCase()!==email);
    if (others.length) protection.removeEditors(others);
    if (protection.canDomainEdit()) protection.setDomainEdit(false);
    sheet.hideColumns(13,6);
    const statusRange=sheet.getRange(2,11,maxRows-1,1);
    const styles=Object.entries(STATUS_STYLES_).map(([status,[background,foreground]])=>
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(status)
        .setBackground(background).setFontColor(foreground).setBold(true).setRanges([statusRange]).build());
    sheet.setConditionalFormatRules([...sheet.getConditionalFormatRules(),...styles]);
  } else {
    if (name==='Semana') {
      validation(1,['0','1','2','3','4','5','6']);
      sheet.getRange('A1').setNote('0 domingo · 1 segunda · 2 terça · 3 quarta · 4 quinta · 5 sexta · 6 sábado.');
    } else {
      sheet.getRange('B1').setNote('Use * com capacidade zero para bloquear o dia inteiro.');
      sheet.getRange('D1').setNote('Data final inclusiva. Deixe vazia para aplicar a regra só à data inicial.');
    }
  }
  sheet.addDeveloperMetadata('AGENDA_LAYOUT','1');
}

function sheets_() {
  const id = props_().getProperty('SHEET_ID');
  if (!id) throw new Error('A agenda ainda não foi configurada.');
  return SpreadsheetApp.openById(id);
}

function rows_(sheet, width) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2,1,sheet.getLastRow()-1,width).getDisplayValues();
}

function capacity_(value, minimum) {
  const text = String(value);
  const num = Number(text);
  if (!/^\d{1,2}$/.test(text) || num < minimum || num > 99) throw new Error('Informe uma capacidade válida.');
  return num;
}

function rule_(type, raw) {
  if (type === 'weekly') {
    if (!/^[0-6]$/.test(String(raw.day)) || !TIME.test(raw.time)) throw new Error('Informe dia da semana e horário válidos.');
    return {day:Number(raw.day), time:raw.time, capacity:capacity_(raw.capacity,1)};
  }
  const end = raw.end || raw.date;
  if (!validDate(raw.date) || !validDate(end) || end < raw.date ||
      (raw.time !== '*' && !TIME.test(raw.time))) throw new Error('Informe um intervalo de datas e um horário válidos.');
  const capacity = capacity_(raw.capacity,0);
  if (raw.time === '*' && capacity !== 0) throw new Error('Use capacidade zero para bloquear o dia inteiro.');
  return {date:raw.date, time:raw.time, capacity, end:raw.end || ''};
}

function rules_(ss, strict = true) {
  const result = {weekly:[], exceptions:[], issues:[]};
  for (const [type, name, keys] of [
    ['weekly','Semana',['day','time','capacity']],
    ['exceptions','Exceções',['date','time','capacity','end']]
  ]) {
    const seen = new Set();
    rows_(ss.getSheetByName(name),keys.length).forEach((row,i) => {
      if (!row.some(Boolean)) return;
      try {
        const value = rule_(type, Object.fromEntries(keys.map((key,j) => [key,row[j]])));
        const key = type === 'weekly' ? value.day+'|'+value.time : [value.date,value.time,value.end || value.date].join('|');
        if (seen.has(key)) throw new Error('Regra duplicada.');
        seen.add(key);
        result[type].push({...value, row:i+2, revision:JSON.stringify(row)});
      } catch (error) {
        result.issues.push(name+' linha '+(i+2)+'. '+error.message);
      }
    });
  }
  if (strict && result.issues.length) throw new Error('A agenda está em revisão. Tente novamente mais tarde.');
  return result;
}

function slots_(date, rules) {
  return scheduleFor(date, rules.weekly, rules.exceptions);
}

function readRows_(sheet) {
  return rows_(sheet, HEADERS_.Agenda.length).map((r,i) => ({
    date:r[0], time:r[1], requested:r[2], name:r[3], pet:r[4], species:r[5], breed:r[6],
    weight:r[7], service:r[8], phone:r[9], status:r[10], warning:r[11], id:r[12],
    created:r[13], updated:r[14], requestKey:r[15], confirmedDate:r[16], confirmedTime:r[17], row:i+2, revision:JSON.stringify(r)
  })).filter(r => r.id || r.date || r.name || r.pet || r.requested);
}

function confirmedCounts_(bookings, exclude) {
  const counts = new Map();
  for (const b of bookings) {
    if (b.status !== 'Confirmado' || b.id === exclude) continue;
    const key = (b.confirmedDate || b.date)+'|'+(b.confirmedTime || b.time);
    counts.set(key,(counts.get(key)||0)+1);
  }
  return counts;
}

function snapshot_(month, rules, bookings, clock) {
  const counts = confirmedCounts_(bookings);
  const today = clock.slice(0,10);
  const days = {};
  for (let d=1; d<=daysInMonth(month); d++) {
    const date = dateKey(month,d);
    const {slots,blocked} = slots_(date,rules);
    if (date < today) { days[date] = {state:'past', slots:[]}; continue; }
    const times = [...slots].sort(([a],[b]) => a.localeCompare(b)).map(([time,cap]) => ({
      time, state:date+' '+time <= clock ? 'past' : (counts.get(date+'|'+time)||0) >= cap ? 'busy' : 'available'
    }));
    days[date] = {state:times.some(s => s.state === 'available') ? 'available' : times.length ? 'unavailable' : blocked ? 'blocked' : 'unavailable', slots:times};
  }
  return {month,today,days,operatingDays:[...new Set(rules.weekly.map(r => r.day))].sort()};
}

function assertAvailable_(b, rules, bookings, clock) {
  if (b.date.slice(0,4) !== agendaYear(clock) || b.date+' '+b.time <= clock) {
    throw new Error('Escolha um horário futuro no ano da agenda.');
  }
  const cap = slots_(b.date,rules).slots.get(b.time) || 0;
  if ((confirmedCounts_(bookings,b.id).get(b.date+'|'+b.time)||0) >= cap) {
    throw new Error('Horário lotado ou bloqueado. Escolha outro horário.');
  }
}

function ensureRow_(sheet,row) {
  const max = sheet.getMaxRows();
  if (row > max) sheet.insertRowsAfter(max,100);
}

function writeBooking_(sheet, b, status, current, requestKey = '') {
  const now = new Date().toISOString();
  const id = current?.id || Utilities.getUuid();
  const row = current?.row || sheet.getLastRow()+1;
  ensureRow_(sheet,row);
  const range = sheet.getRange(row,1,1,HEADERS_.Agenda.length);
  const values = [b.date,b.time,'',b.name,b.pet,b.species,b.breed,b.weight,b.service,b.phone,
    status,'',id,current?.created || now,now,current?.requestKey || requestKey,status === 'Confirmado' ? b.date : '',status === 'Confirmado' ? b.time : ''];
  range.setNumberFormat('@');
  sheet.getRange(row,8).setNumberFormat('0.########');
  range.setValues([values]);
  return id;
}

function sameBooking_(a,b) {
  return a.date === b.date && a.time === b.time && a.phone === b.phone &&
    a.pet.toLowerCase() === b.pet.toLowerCase() && a.service === b.service;
}

function conflicting_(booking,rules,counts) {
  const date = booking.confirmedDate || booking.date;
  const time = booking.confirmedTime || booking.time;
  return booking.status === 'Confirmado' &&
    (counts.get(date+'|'+time)||0) > (slots_(date,rules).slots.get(time)||0);
}

function processarEdicao_(event) {
  const sheet = event.range.getSheet();
  if (!Object.prototype.hasOwnProperty.call(HEADERS_,sheet.getName())) return;
  withLock_(() => {
    const ss = sheet.getParent();
    const agenda = ss.getSheetByName('Agenda');
    const rules = rules_(ss,false);
    const bookings = readRows_(agenda);
    if (sheet.getName() === 'Agenda') {
      const first = Math.max(2,event.range.getRow());
      const last = event.range.getLastRow();
      for (const b of bookings.filter(b => first <= b.row && b.row <= last)) {
        try {
          const clean = bookingFields(b);
          const status = b.requested || b.status || 'Pendente';
          if (!STATUSES.includes(status)) throw new Error('Escolha um status válido.');
          if (status === 'Confirmado' && (b.requested || b.date !== b.confirmedDate ||
              b.time !== b.confirmedTime || b.date+' '+b.time > clock_())) {
            if (rules.issues.length) throw new Error('Corrija as regras semanais ou exceções.');
            assertAvailable_({...clean,id:b.id || undefined},rules,bookings,clock_());
          }
          const id = writeBooking_(agenda,clean,status,b);
          b.id = id;
          b.status = status;
          b.confirmedDate = status === 'Confirmado' ? clean.date : '';
          b.confirmedTime = status === 'Confirmado' ? clean.time : '';
        } catch (error) {
          agenda.getRange(b.row,12).setValue(error.message);
        }
      }
    }
    const current = readRows_(agenda);
    const counts = confirmedCounts_(current);
    const today = clock_().slice(0,10);
    for (const b of current.filter(b => b.date >= today && b.status === 'Confirmado')) {
      if (conflicting_(b,rules,counts)) agenda.getRange(b.row,12).setValue('Conflito de capacidade ou bloqueio. Revise o atendimento.');
      else if (b.warning.startsWith('Conflito de capacidade')) agenda.getRange(b.row,12).clearContent();
    }
  });
}

const clock_ = () => Utilities.formatDate(new Date(),'America/Sao_Paulo','yyyy-MM-dd HH:mm');

function adminAction_(action, data, ss) {
  const sheet = ss.getSheetByName('Agenda');
  const bookings = readRows_(sheet);
  const rules = rules_(ss,false);
  const clock = clock_();
  if (action === 'adminRead') {
    if (!MONTH.test(data.month)) throw new Error('Mês inválido.');
    const monthRows = bookings.filter(b => b.date.startsWith(data.month) || (!validDate(b.date) && b.warning));
    const counts = confirmedCounts_(bookings);
    const listed = monthRows.map(b => ({...b, requestKey:undefined, revision:digest_(b.revision),
      warning:b.warning || (b.date >= clock.slice(0,10) && conflicting_(b,rules,counts) ? 'Conflito de capacidade ou bloqueio.' : '')}));
    return {bookings:listed, rules};
  }
  if (action === 'adminSave') {
    const current = data.id ? bookings.find(b => b.id === data.id) : undefined;
    if (data.id && (!current || digest_(current.revision) !== data.revision)) throw new Error('A agenda mudou. Atualize antes de salvar.');
    const clean = bookingFields(data.booking || {});
    if (!STATUSES.includes(data.status)) throw new Error('Status inválido.');
    const sameSlot = current?.confirmedDate === clean.date && current?.confirmedTime === clean.time;
    const historicalEdit = current?.status === 'Confirmado' && sameSlot && clean.date+' '+clean.time <= clock;
    if (data.status === 'Confirmado' && !historicalEdit) {
      if (rules.issues.length) throw new Error('Corrija as regras semanais ou exceções.');
      assertAvailable_({...clean,id:current?.id},rules,bookings,clock);
    }
    return {id:writeBooking_(sheet,clean,data.status,current)};
  }
  if (action === 'adminRule') {
    if (!['weekly','exceptions'].includes(data.type)) throw new Error('Tipo de regra inválido.');
    const weekly = data.type === 'weekly';
    const target = ss.getSheetByName(weekly ? 'Semana' : 'Exceções');
    const width = weekly ? 3 : 4;
    const row = data.row || target.getLastRow()+1;
    if (!Number.isInteger(row) || row < 2 || row > target.getLastRow()+1) throw new Error('Linha inválida.');
    ensureRow_(target,row);
    const range = target.getRange(row,1,1,width);
    if (data.row && JSON.stringify(range.getDisplayValues()[0]) !== data.revision) throw new Error('As regras mudaram. Atualize antes de salvar.');
    const removing = Boolean(data.remove && data.row);
    const rule = removing ? null : rule_(data.type,data.rule || {});
    const rest = rules[data.type].filter(r => r.row !== row);
    if (rule && rest.some(r => r.time === rule.time &&
        (weekly ? r.day === rule.day : r.date === rule.date && (r.end || r.date) === (rule.end || rule.date)))) {
      throw new Error('Já existe uma regra para esse horário.');
    }
    const proposed = {...rules,[data.type]:rule ? [...rest,{...rule,row}].sort((a,b)=>a.row-b.row) : rest};
    const counts = confirmedCounts_(bookings);
    for (const [key,count] of counts) {
      const [date,time] = key.split('|');
      if (date+' '+time <= clock) continue;
      const oldCap = slots_(date,rules).slots.get(time) || 0;
      const newCap = slots_(date,proposed).slots.get(time) || 0;
      if (newCap < count && newCap < oldCap) {
        throw new Error('Horário com atendimento confirmado em '+date+' às '+time+'. Reagende ou cancele antes de reduzir as vagas.');
      }
    }
    if (removing) range.clearContent();
    else range.setNumberFormat('@').setValues([weekly ? [String(rule.day),rule.time,String(rule.capacity)] :
      [rule.date,rule.time,String(rule.capacity),rule.end]]);
    return {};
  }
  throw new Error('Operação inválida.');
}

function adminFromSheet(action, data) {
  requireAdmin_();
  return withLock_(() => ({ok:true,...adminAction_(action,data || {},sheets_())}));
}

function digest_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text));
}

function limit_(key, max, seconds) {
  const now = Date.now();
  const cache = CacheService.getScriptCache();
  const state = JSON.parse(cache.get(key) || 'null');
  const current = state && state.until > now ? state : {count:0,until:now+seconds*1000};
  if (current.count >= max) throw new Error('Muitas tentativas. Aguarde e tente novamente.');
  current.count++;
  cache.put(key,JSON.stringify(current),Math.max(1,Math.ceil((current.until-now)/1000)));
}

function privateAction_(action,data) {
  if (action === 'loginGate') {
    const now = Date.now();
    const gate = JSON.parse(props_().getProperty('LOGIN_GATE') || 'null');
    const state = gate && gate.until > now ? gate : {count:0,until:now+900000};
    if (state.count >= 8) throw new Error('Muitas tentativas. Aguarde 15 minutos.');
    state.count++;
    props_().setProperty('LOGIN_GATE',JSON.stringify(state));
    return {};
  }
  if (action === 'sessionCreate') {
    const now = Date.now();
    const all = props_().getProperties();
    const active = Object.keys(all).filter(k => k.startsWith('session:'));
    for (const key of active) if (+all[key] <= now) props_().deleteProperty(key);
    props_().deleteProperty('LOGIN_GATE');
    const expiresInSeconds=data.remember===true ? 30*24*60*60 : 8*60*60;
    props_().setProperty('session:'+data.session,String(now+expiresInSeconds*1000));
    return {expiresInSeconds};
  }
  if (!data.session || !(+props_().getProperty('session:'+data.session) > Date.now())) return {unauthorized:true};
  if (action === 'logout') {props_().deleteProperty('session:'+data.session); return {};}
  return adminAction_(action,data,sheets_());
}

function handle_(action,data) {
  if (action !== 'availability' && action !== 'request') return privateAction_(action,data);
  if (action === 'request') {
    limit_('request-global',45,60);
    if (data.client) limit_('request-'+data.client,8,600);
  }
  const ss = sheets_(), clock = clock_();
  const sheet = ss.getSheetByName('Agenda');
  const bookings = readRows_(sheet);
  if (action === 'availability') {
    if (!MONTH.test(data.month) || data.month.slice(0,4) !== agendaYear(clock)) return {today:clock.slice(0,10),reset:true};
    return snapshot_(data.month,rules_(ss),bookings,clock);
  }
  const b = bookingFields(data.booking || {});
  if (!/^[0-9a-f-]{36}$/.test(data.key || '')) throw new Error('Atualize a página para solicitar novamente.');
  const previous = bookings.find(r => r.requestKey === data.key);
  if (previous) {
    if (!sameBooking_(previous,b)) throw new Error('Inicie uma nova solicitação.');
    return {};
  }
  const duplicate = bookings.find(r => ['Pendente','Confirmado'].includes(r.status) && sameBooking_(r,b));
  if (duplicate) return {};
  assertAvailable_(b,rules_(ss),bookings,clock);
  writeBooking_(sheet,b,'Pendente',null,data.key);
  return {};
}

function doPost(event) {
  let out;
  try {
    const envelope = JSON.parse(event.postData.contents);
    const expected = props_().getProperty('GATEWAY_SECRET');
    if (!expected || expected.length < 43 || typeof envelope.secret !== 'string' || envelope.secret.length !== expected.length ||
        !constantEqual_(envelope.secret,expected)) return response_({ok:false,error:'Acesso negado.'});
    const {action,data} = envelope;
    // Availability reads the central sheet on every refresh. Only writes need the global lock.
    const result = action === 'availability' ? handle_(action,data) : withLock_(() => handle_(action,data));
    out = result.unauthorized ? {ok:false,unauthorized:true,error:'Sessão encerrada. Entre novamente.'} : {ok:true,...result};
  } catch (error) {
    const message = String(error.message || '');
    out = {ok:false,error:/^(Escolha|Horário|Informe|Preencha|Use capacidade|Já existe|As regras|A agenda|Corrija|Atualize|Inicie|Muitas|Mês inválido|Status inválido)/.test(message) ?
      message : 'Não foi possível concluir a operação na agenda.'};
  }
  return response_(out);
}

function constantEqual_(a,b) {
  let mismatch = 0;
  for (let i=0;i<b.length;i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function response_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
