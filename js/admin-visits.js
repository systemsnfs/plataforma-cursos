/* Indicadores privados de visitas; endpoint valida administrador no servidor. */
(async () => {
  const panel=document.getElementById("legionVisits");
  if(!panel)return;
  const status=document.getElementById("legionVisitsStatus");
  try{
    const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
    const {data:{user},error:userError}=await sb.auth.getUser();
    if(userError||!user)return;
    const {data:{session}}=await sb.auth.getSession();
    if(!session?.access_token)return;
    const response=await fetch(SUPABASE_URL+"/functions/v1/site-visits",{
      headers:{"Authorization":"Bearer "+session.access_token,"apikey":SUPABASE_ANON_KEY}
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(data.error||"Indicadores indisponíveis");
    const fmt=new Intl.NumberFormat("pt-BR");
    for(const [key,id] of [["today","legionVisitToday"],["last7","legionVisitWeek"],["last30","legionVisitMonth"],["total","legionVisitTotal"]]){
      document.getElementById(id).textContent=fmt.format(Number(data[key]||0));
    }
    status.textContent="Visitas aproximadas; cada aba conta uma nova sessão após 30 minutos. Histórico iniciado com a ativação deste recurso.";
  }catch(error){
    status.textContent="Não foi possível carregar as visitas agora. Os outros indicadores continuam disponíveis.";
    console.warn("Indicadores de visitas:",error);
  }
})();
