import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status,headers:{"Content-Type":"application/json"}});
function hex(bytes: Uint8Array) {return [...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function validate(req: Request, id: string, secret: string) {
  const sig = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const ts = sig.match(/(?:^|,)\s*ts=([^,]+)/)?.[1];
  const signature = sig.match(/(?:^|,)\s*v1=([a-fA-F0-9]+)/)?.[1];
  if (!requestId || !ts || !signature || !/^\d{10,17}$/.test(ts)) return false;
  const timestampMs = Number(ts.length === 10 ? Number(ts)*1000 : ts);
  // O Mercado Pago tenta novamente notificações antigas após falhas HTTP.
  // A autenticidade é validada por HMAC abaixo; não rejeitar apenas pela idade do ts.
  if (!Number.isFinite(timestampMs) || timestampMs <= 0 || timestampMs > Date.now()+5*60*1000) return false;
  // IDs alfanuméricos de orders devem ser normalizados para minúsculas no HMAC (Mercado Pago).
  const manifest = "id:"+id.toLowerCase()+";request-id:"+requestId+";ts:"+ts+";";
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const digest=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(manifest))));
  if (digest.length !== signature.length) return false;
  let diff=0;for(let i=0;i<digest.length;i++)diff|=digest.charCodeAt(i)^signature.toLowerCase().charCodeAt(i);
  return diff===0;
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"Método não permitido"},405);
 const secret=Deno.env.get("MP_WEBHOOK_SECRET_PROD");
 const token=Deno.env.get("MP_ACCESS_TOKEN_PROD");
 if(!secret||!token)return json({error:"Webhook ainda não configurado"},503);
 const u=new URL(req.url);const rawId=u.searchParams.get("data.id")??u.searchParams.get("data_id");
 if(!rawId||!/^[a-zA-Z0-9_-]{8,80}$/.test(rawId))return json({error:"ID inválido"},400);
 if(!(await validate(req,rawId,secret)))return json({error:"Assinatura inválida"},401);
 try{
   const body=await req.json();
   if(body?.type!=="order"||body?.live_mode!==true)return json({ok:true,ignored:true});
   if(body?.data?.id!==rawId)return json({error:"Identificador divergente"},400);
   const r=await fetch("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(rawId),{headers:{"Authorization":"Bearer "+token}});
   // A simulação pode usar um ID fictício. Uma order inexistente não
   // deve criar ou aprovar nada, nem ser tratada como falha de entrega HTTP.
   // Erros transitórios (429/5xx) continuam com resposta de falha para retry.
   if(r.status===404)return json({ok:true,ignored:true,reason:"order_not_found"});
   if(!r.ok) {console.error("Falha consulta order",r.status);return json({error:"Não foi possível verificar order"},502);}
   const order=await r.json();
   if(String(order.id)!==rawId || !/^[a-f0-9-]{36}$/i.test(String(order.external_reference??"")))return json({ok:true,ignored:true});
   const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
   const {data:payment,error:lookupError}=await admin.from("payments").select("id,user_id,course_id,amount,status,provider_order_id,telegram_addon,raw_payload").eq("id",order.external_reference).maybeSingle();
   if(lookupError)throw lookupError;
   if(!payment || !payment.course_id || (payment.provider_order_id && payment.provider_order_id!==order.id))return json({ok:true,ignored:true});
   // Nunca processar transações de teste nem pedidos antigos na função de produção.
   // O checkout oficial futuro deve gravar este marcador apenas no servidor.
   if(payment.raw_payload?.payment_environment!=="production")return json({ok:true,ignored:true});
   // A credencial oficial e o marcador do pedido identificam o ambiente;
   // rejeitar explicitamente uma order de teste, inclusive se GET omitir live_mode.
   if(order.live_mode===false)return json({ok:true,ignored:true});
   const expected=Math.round(Number(payment.amount)*100);
   const received=Math.round(Number(order.total_paid_amount??0)*100);
   const ordered=Math.round(Number(order.total_amount??0)*100);
   const approved=order.status==="processed"&&order.status_detail==="accredited"&&received>=expected&&ordered===expected&&(order.currency??order.currency_id)==="BRL"&&order.live_mode!==false;
   const refunded=["refunded","charged_back","cancelled"].includes(String(order.status).toLowerCase());
   // A compra POSTERIOR do Telegram já pertence a um aluno matriculado.
   // Nunca chamar onboarding nem alterar a matrícula do curso por um upgrade.
   if(payment.raw_payload?.purchase_type==="telegram_later"){
     if(!payment.user_id||payment.telegram_addon!==true)return json({ok:true,ignored:true});
     // Registrar o reembolso do Telegram mesmo se a matrícula do curso
     // já estiver revogada: evita manter pagamento estornado como aprovado.
     if(refunded){
       const {error:refundError}=await admin.from("payments")
         .update({status:"refunded",updated_at:new Date().toISOString()})
         .eq("id",payment.id);
       if(refundError)throw refundError;
       return json({ok:true,telegram_upgrade:true});
     }
     const {data:enrollment,error:enrollError}=await admin.from("enrollments")
       .select("id").eq("user_id",payment.user_id).eq("course_id",payment.course_id)
       .eq("status","active").maybeSingle();
     if(enrollError)throw enrollError;
     if(!enrollment)return json({ok:true,ignored:true});
     if(approved){
       const {error:e}=await admin.from("payments")
         .update({status:"approved",provider_order_id:order.id,updated_at:new Date().toISOString()})
         .eq("id",payment.id);
       if(e)throw e;
     }else if(refunded){
       const {error:e}=await admin.from("payments")
         .update({status:"refunded",updated_at:new Date().toISOString()})
         .eq("id",payment.id);
       if(e)throw e;
     }
     return json({ok:true,telegram_upgrade:true});
   }
   if(approved){
     const {error:updateError}=await admin.from("payments").update({status:"approved",provider_order_id:order.id,provider_payment_id:null,updated_at:new Date().toISOString()}).eq("id",payment.id);
     if(updateError)throw updateError;
     // Confirma a order no Mercado Pago e convida novos compradores.
     // Falha no envio de e-mail não invalida a confirmação do pagamento.
     try {
       const onboarding=await fetch(Deno.env.get("SUPABASE_URL")!+"/functions/v1/payment-onboarding-prod",{
         method:"POST",
         headers:{"Content-Type":"application/json"},
         body:JSON.stringify({payment_id:payment.id})
       });
       if(!onboarding.ok)console.warn("Convite automático ainda pendente",onboarding.status);
     }catch(inviteError){console.warn("Não foi possível preparar convite automático:",inviteError);}
     if(payment.user_id){
     const {error:enrollError}=await admin.from("enrollments").upsert({
       user_id:payment.user_id,course_id:payment.course_id,status:"active",payment_id:String(order.id),updated_at:new Date().toISOString()
     },{onConflict:"user_id,course_id"});
      if(enrollError)throw enrollError;
    }
   } else if(refunded){
     const {error:updateError}=await admin.from("payments").update({status:"refunded",updated_at:new Date().toISOString()}).eq("id",payment.id);
     if(updateError)throw updateError;
     // Revogação automática requer avaliar outros pagamentos válidos pelo mesmo curso.
     if(payment.user_id){
     // A consultoria comprada separadamente não mantém matrícula do curso.
     // Além de um pedido oficial válido, pode existir uma matrícula legada de teste.
     // Não revogar se houver outra compra de CURSO aprovada na mesma conta.
     const {data:others,error:othersError}=await admin.from("payments")
       .select("id,raw_payload").eq("user_id",payment.user_id).eq("course_id",payment.course_id)
       .eq("status","approved").neq("id",payment.id).limit(100);
     if(othersError)throw othersError;
     const hasOtherCoursePurchase=(others??[]).some(p=>p.raw_payload?.purchase_type!=="telegram_later");
     if(!hasOtherCoursePurchase){
       const {error:e}=await admin.from("enrollments").update({status:"refunded",updated_at:new Date().toISOString()}).eq("user_id",payment.user_id).eq("course_id",payment.course_id);
       if(e)throw e;
     }
    }
   } else if(payment.status!=="approved"){
     const {error:e}=await admin.from("payments").update({status:String(order.status??"pending"),updated_at:new Date().toISOString()}).eq("id",payment.id);
     if(e)throw e;
   }
   return json({ok:true});
 }catch(e){console.error("mp-webhook",e);return json({error:"Falha ao processar notificação"},500);}
});
