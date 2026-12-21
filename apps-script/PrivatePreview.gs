// Install only in the owner-only homologation deployment.
function doGet() {
  requireAdmin_();
  return HtmlService.createHtmlOutputFromFile('PrivateSite')
    .setTitle('Agenda 2027 — Teste privado')
    .addMetaTag('viewport','width=device-width, initial-scale=1');
}

function privatePreviewCall(action,data) {
  requireAdmin_();
  if (action==='availability') return {ok:true,...handle_(action,{month:data.month})};
  if (action==='request') {
    return withLock_(()=>({ok:true,...handle_(action,{
      booking:data.booking,key:data.key,client:'private-preview'
    })}));
  }
  throw new Error('Operação indisponível na prévia privada.');
}
