export const HEADERS_ = {
  Agenda: ['Data','Horário','Status solicitado','Responsável','Pet','Espécie','Raça','Peso (kg)','Serviço','WhatsApp',
    'Status','Aviso','Identificador','Criado em','Data da última alteração','Chave da solicitação','Data confirmada','Horário confirmado'],
  Semana: ['Dia (0=domingo)','Horário','Capacidade'],
  'Exceções': ['Data inicial','Horário ou *','Capacidade (0=bloqueado)','Data final (opcional)']
};
export const PALETTE_ = {
  wine:'#800B15', berry:'#B51C36', ink:'#4B1421', blush:'#FFE4EB',
  cream:'#FAF2EC', white:'#FFFFFF', line:'#EED4DB', mist:'#FFF5F7'
};
export const SHEET_WIDTHS_ = {
  Agenda:[112,86,150,176,145,98,150,95,215,130,121,240,150,178,196,175,130,135],
  Semana:[158,122,121],
  'Exceções':[128,122,183,163]
};
export const STATUS_STYLES_ = {
  Pendente:['#FFE4EB','#800B15'],
  Confirmado:['#800B15','#FFFFFF'],
  Cancelado:['#FAF2EC','#4B1421'],
  Recusado:['#B51C36','#FFFFFF']
};
