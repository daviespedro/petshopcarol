export const FIRST_AGENDA_YEAR = 2027;
export const agendaYear = clock => String(Math.max(FIRST_AGENDA_YEAR, Number(clock.slice(0,4))));
export const OPEN_DAYS = Object.freeze([0,2,3,4,5,6]);
export const NORMAL = Object.freeze(['09:30','10:30','11:30','13:30','14:30','15:30']);
export const SERVICES = Object.freeze([
  'Banho e tosa', 'Banho e hidratação', 'Banho e tosa geral',
  'Banho e tosa higiênica', 'Banho e tosa da raça', 'Banho, tosa e hidratação'
]);
export const STATUSES = ['Pendente', 'Confirmado', 'Cancelado', 'Recusado'];
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
export const dateKey = (month, day) => month + '-' + String(day).padStart(2, '0');
export const daysInMonth = month => new Date(Date.UTC(+month.slice(0,4), +month.slice(5), 0)).getUTCDate();
export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
export const validDate = date => typeof date === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(date) &&
  MONTH.test(date.slice(0,7)) && +date.slice(8) >= 1 && +date.slice(8) <= daysInMonth(date.slice(0,7));

export function localClock(now = new Date()) {
  return now.toLocaleString('sv-SE', {timeZone: 'America/Sao_Paulo', hourCycle: 'h23'}).slice(0,16);
}

export function weightOf(value) {
  const text = String(value ?? '').trim();
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : NaN;
}

export function bookingFields(input) {
  const record = {};
  for (const key of ['name', 'pet', 'breed']) {
    const value = String(input[key] ?? '').trim();
    if (!value || value.length > 80 || /^[=+@\-']/.test(value) || /[\x00-\x1f\x7f]/.test(value)) {
      throw new Error('Preencha responsável, pet e raça com texto válido de até 80 caracteres.');
    }
    record[key] = value;
  }
  record.species = input.species;
  record.service = input.service;
  if (!['Cachorro','Gato'].includes(record.species) || !SERVICES.includes(record.service)) {
    throw new Error('Selecione o tipo de animal e o serviço.');
  }
  record.phone = String(input.phone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (!/^\d{10,11}$/.test(record.phone)) throw new Error('Informe o WhatsApp com DDD.');
  record.weight = weightOf(input.weight);
  if (!Number.isFinite(record.weight) || record.weight <= 0) throw new Error('Informe um peso positivo em kg.');
  if (!validDate(input.date) || !TIME.test(input.time)) throw new Error('Informe data e horário válidos.');
  return {...record, date: input.date, time: input.time};
}

export function scheduleFor(date, weekly, exceptions) {
  const slots = new Map(weekly.filter(r => r.day === weekday(date)).map(r => [r.time, r.capacity]));
  const overrides = exceptions.filter(r => r.date <= date && date <= (r.end || r.date));
  if (overrides.some(r => r.time === '*' && r.capacity === 0)) slots.clear();
  for (const row of overrides) {
    if (row.time === '*') continue;
    if (row.capacity) slots.set(row.time, row.capacity);
    else slots.delete(row.time);
  }
  return {slots, blocked: overrides.some(r => r.capacity === 0)};
}
