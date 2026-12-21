import {config} from './config.js';

export async function api(action, data = {}, signal = AbortSignal.timeout(20000)) {
  let response, result;
  try {
    response = await fetch(config.apiUrl, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action, ...data}), signal
    });
    result = await response.json();
  } catch {
    throw new Error('Não foi possível conectar à agenda. Confira sua conexão e tente novamente.');
  }
  if (!response.ok || result?.ok !== true) {
    const error = new Error(result?.error || 'A agenda retornou uma resposta inválida.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export const readAvailability = month => api('availability', {month});
