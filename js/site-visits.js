/* Contagem aproximada de visitas nas páginas públicas.
   Uma sessão por aba a cada 30 minutos; sem IP, nome, e-mail ou cookies analíticos. */
(() => {
  try {
    const key="legion_visit_session_v1";
    const now=Date.now();
    let session=null;
    try { session=JSON.parse(sessionStorage.getItem(key)||"null"); } catch {}
    if(session && typeof session.id==="string" && session.expires>now) return;
    if(!crypto?.randomUUID) return;
    session={id:crypto.randomUUID(),expires:now+30*60*1000};
    sessionStorage.setItem(key,JSON.stringify(session));
    if(typeof SUPABASE_URL!=="string")return;
    fetch(SUPABASE_URL+"/functions/v1/site-visits",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({session_id:session.id}),keepalive:true
    }).catch(()=>{ /* Analítica nunca impede a navegação do usuário. */ });
  }catch{ /* Não prejudicar checkout, login ou outras funções do site. */ }
})();
