export const labelDate = date => new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo'
}).format(new Date(date + 'T12:00:00Z'));

export function whatsappUrl(number, {name, pet, species, breed, weight, service, phone, date, time, notes}) {
  const text = [
    'Olá! Gostaria de solicitar um agendamento para meu pet.', '',
    'Data: ' + date.split('-').reverse().join('/'), 'Horário: ' + time,
    'Responsável: ' + name, 'Pet: ' + pet, 'Tipo: ' + species.toLowerCase(),
    'Raça: ' + breed, 'Peso: ' + String(weight).replace('.', ',') + ' kg',
    'Serviço: ' + service, 'WhatsApp: ' + phone,
    ...(notes?.trim() ? ['Observações: ' + notes.trim()] : []),
    '', 'Aguardo a confirmação do atendimento.'
  ].join('\n');
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
}
