import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async (req:Request)=>{
 const callerOrigin = req.headers.get("origin");
 const origin = callerOrigin === NEW_SITE ? NEW_SITE : OLD_SITE;

const headers={
  "Access-Control-Allow-Origin":origin,
  "Access-Control-Allow-Headers":"content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Content-Type":"application/json"
};
const reply=(payload:unknown,status=200)=>new Response(JSON.stringify(payload),{status,headers});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;


  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply({error:"Método não permitido."},405);
  // A origem é verificada apenas para chamadas do navegador; não serve como autenticação.
  const suppliedOrigin=req.headers.get("origin");
  if(suppliedOrigin && suppliedOrigin!==origin)return reply({error:"Origem inválida."},403);
  try{
    const body=await req.json().catch(()=>null);
    const paymentId=body?.payment_id;
    if(typeof paymentId!=="string"||!uuid.test(paymentId))return reply({error:"Pedido inválido."},400);
    const token=Deno.env.get("MP_ACCESS_TOKEN_PROD");
    if(!token)return reply({error:"Pagamento indisponível."},503);
    const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{
      auth:{persistSession:false,autoRefreshToken:false}
    });
    const {data:payment,error:paymentError}=await admin.from("payments")
      .select("id,user_id,course_id,buyer_email,buyer_name,provider_order_id,status,amount,telegram_addon,provider,raw_payload")
      .eq("id",paymentId).maybeSingle();
    if(paymentError)throw paymentError;
    if(!payment||payment.provider!=="mercadopago"||!payment.provider_order_id||
       !/^[a-zA-Z0-9_-]{8,80}$/.test(payment.provider_order_id))return reply({ok:true,confirmed:false});

    // Proibir que a função oficial processe registros de testes.
    if(payment.raw_payload?.payment_environment!=="production")
      return reply({ok:true,confirmed:false},403);
    // A confirmação é sempre obtida com o token privado do Mercado Pago.
    // Nunca aceitar "sucesso" da URL nem dados informados pelo visitante como prova de pagamento.
    const response=await fetch("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(payment.provider_order_id),{
      headers:{"Authorization":"Bearer "+token,"Accept":"application/json"}
    });
    if(!response.ok){
      console.warn("Falha consultando ordem Mercado Pago",response.status);
      return reply({ok:true,confirmed:false});
    }
    const order=await response.json();
    const expected=Math.round(Number(payment.amount)*100);
    const charged=Math.round(Number(order.total_amount??0)*100);
    const paid=Math.round(Number(order.total_paid_amount??0)*100);
    const currency=order.currency??order.currency_id;
    const confirmed=String(order.id)===payment.provider_order_id&&
      String(order.external_reference)===payment.id&&
      order.status==="processed"&&order.status_detail==="accredited"&&
      currency==="BRL"&&order.live_mode!==false&&
      Number.isSafeInteger(expected)&&expected>0&&charged===expected&&paid>=expected;
    if(!confirmed)return reply({ok:true,confirmed:false});

    const email=String(payment.buyer_email??"").trim().toLowerCase();
    if(email.length<5||email.length>254||!email.includes("@")||email.includes(" "))return reply({error:"E-mail de compra inválido."},500);
    if(payment.status!=="approved"){
      const {error:updateError}=await admin.from("payments")
        .update({status:"approved",updated_at:new Date().toISOString()})
        .eq("id",payment.id).in("status",["pending","processed","accredited","approved"]);
      if(updateError)throw updateError;
    }

    // Impede convidar novamente quem já tem conta. A pesquisa é administrativa,
    // nunca feita pelo navegador e não revela dados pessoais na resposta.
    let account=null;

    for(let page=1;page<=10;page++){
      const {data,error}=await admin.auth.admin.listUsers({page,perPage:200});
      if(error)throw error;
      account=(data?.users??[]).find(u=>u.email?.trim().toLowerCase()===email)??null;
      if(account)break;
      if((data?.users??[]).length<200)break;
    }
    // Uma compra já vinculada a outra conta não pode conceder acesso a uma segunda.
    if(account&&payment.user_id&&payment.user_id!==account.id){
      console.error("Pedido já vinculado a outro usuário.");
      return reply({error:"Não foi possível vincular esta compra."},409);
    }
    // Não vincular uma compra a contas desativadas ou de administradores.
    if(account){
      const {data:profile,error:profileError}=await admin.from("profiles")
        .select("role,active").eq("id",account.id).maybeSingle();
      if(profileError)throw profileError;
      if(profile?.role==="student"&&profile.active===true){
        const {error:linkError}=await admin.from("payments")
          .update({user_id:account.id,updated_at:new Date().toISOString()})
          .eq("id",payment.id).or("user_id.is.null,user_id.eq."+account.id);
        if(linkError)throw linkError;
        const {error:enrollError}=await admin.from("enrollments").upsert({
          user_id:account.id,course_id:payment.course_id,status:"active",
          payment_id:String(order.id),updated_at:new Date().toISOString()
        },{onConflict:"user_id,course_id"});
        if(enrollError)throw enrollError;
      }else console.warn("Perfil não habilitado para matrícula");
    }
    return reply({ok:true,confirmed:true,existing_account:!!account});
  }catch(err){
    console.error("payment-onboarding:",err);
    return reply({error:"Não foi possível verificar sua compra agora."},500);
  }
});
