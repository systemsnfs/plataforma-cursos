"use strict";
const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
const heading=document.getElementById("upgradeHeading");
const message=document.getElementById("upgradeMessage");
const retry=document.getElementById("upgradeRetry");
const login=document.getElementById("upgradeLogin");
const id=new URLSearchParams(location.search).get("pedido");
// Consulta o ambiente da compra, nunca cria um novo pedido nesta tela.
const paymentMode = id ? localStorage.getItem("legion_payment_env_" + id) : null;
const targetEnvironment = paymentMode === "production" || paymentMode === "test"
  ? paymentMode
  : "test"; // Compras antigas sem identificação de ambiente são de teste.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let attempt=0,busy=false,timeout=null;
const TOTAL=24;
function show(title,text){heading.textContent=title;message.textContent=text;}
function stop(){if(timeout!==null){clearTimeout(timeout);timeout=null;}}
function schedule(){
  stop();
  if(attempt>=TOTAL){
    retry.hidden=false;
    show("Ainda não recebemos a confirmação",
      "Seu pedido continua registrado. Não compre novamente. Você pode verificar o mesmo pedido usando o botão abaixo.");
  }else if(!document.hidden){
    timeout=setTimeout(()=>void check(),5000);
  }
}
async function check(){
  if(busy)return;
  if(location.protocol!=="https:"){
    show("Conexão não segura","Abra esta página usando HTTPS antes de entrar na sua conta.");
    retry.hidden=true;return;
  }
  if(!id||!uuid.test(id)){
    show("Pedido não identificado","Volte à área do aluno para consultar seu acesso ou contate o suporte.");
    retry.hidden=true;return;
  }
  busy=true;attempt++;
  retry.hidden=true;
  show("Verificando pagamento...","Consultando a aprovação do Mercado Pago com segurança.");
  try{
    const {data:{session},error:sessionError}=await sb.auth.getSession();
    if(sessionError||!session?.access_token){
      stop();login.hidden=false;
      show("Entre em sua conta","Para verificar o pagamento, faça login com a mesma conta que comprou a consultoria.");
      return;
    }
    const res=await fetch(SUPABASE_URL+"/functions/v1/telegram-upgrade-status" + (targetEnvironment === "production" ? "-prod" : ""),{
      method:"POST",headers:{
        "apikey":SUPABASE_ANON_KEY,
        "Authorization":"Bearer "+session.access_token,
        "Content-Type":"application/json"
      },
      body:JSON.stringify({payment_id:id})
    });
    const body=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(body.error||"Falha ao consultar o pagamento.");
    if(body.confirmed){
      stop();
      show("Pagamento aprovado! ✓","Sua consultoria está liberada. Volte à área do aluno para acessar o grupo do Telegram.");
      retry.hidden=true;
      return;
    }
    if(body.state==="refunded"){
      stop();
      show("Compra não concluída","Esta compra foi cancelada ou estornada. Nenhum acesso adicional foi liberado.");
      return;
    }
    show("Aguardando confirmação","O Mercado Pago ainda está processando seu pedido. A verificação será repetida automaticamente.");
    schedule();
  }catch(err){
    console.warn("Consulta da compra Telegram:",err);
    show("Verificação indisponível","Não faça outra compra. Vamos consultar este mesmo pedido novamente.");
    schedule();
  }finally{busy=false}
}
retry.addEventListener("click",()=>{attempt=0;stop();void check()});
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&timeout===null&&attempt>0&&attempt<TOTAL&&
     !heading.textContent.includes("Pagamento aprovado")&&login.hidden){
    void check();
  }
});
void check();
