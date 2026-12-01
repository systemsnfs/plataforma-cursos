import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async(req:Request)=>{
 const callerOrigin = req.headers.get("origin");
 const origin = callerOrigin === NEW_SITE ? NEW_SITE : OLD_SITE;

const headers = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Content-Type":"application/json"};
const send=(obj:unknown,status=200)=>new Response(JSON.stringify(obj),{status,headers});

 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST"||req.headers.get("origin")!==origin)return send({error:"Requisição inválida."},403);
 const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)return send({error:"Faça login."},401);
 try{
  const url=Deno.env.get("SUPABASE_URL")!;
  const client=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{auth:{persistSession:false}});
  const {data:{user},error}=await client.auth.getUser(token);
  if(error||!user?.email||!user.email_confirmed_at)return send({error:"Confirme seu e-mail antes de liberar a compra."},403);
  const admin=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const {data:profile}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
  if(profile?.role!=="student"||profile.active!==true)return send({error:"Conta de aluno não autorizada."},403);
  const email=user.email.trim().toLowerCase();
  // Concilia somente compras pendentes do próprio e-mail confirmado.
  // Nunca confia na tela de sucesso nem no status enviado pelo navegador.
  const {data:pending,error:pendingError}=await admin.from("payments")
    .select("id,course_id,user_id,provider_order_id,amount,status,telegram_addon,raw_payload")
    .eq("status","pending").eq("buyer_email",email).limit(20);
  if(pendingError)throw pendingError;
  const mpToken=Deno.env.get("MP_ACCESS_TOKEN_PROD");
  if(mpToken){
    for(const payment of pending??[]){
      if(payment.raw_payload?.payment_environment!=="production" || payment.raw_payload?.purchase_type!=="course")continue;
      if(!payment.provider_order_id||!payment.course_id||
         (payment.user_id&&payment.user_id!==user.id))continue;
      try{
        const r=await fetch("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(payment.provider_order_id),{
          headers:{"Authorization":"Bearer "+mpToken,"Accept":"application/json"}
        });
        if(!r.ok){console.warn("Consulta de pedido pendente falhou:",r.status);continue;}
        const order=await r.json();
        const expected=Math.round(Number(payment.amount)*100);
        const charged=Math.round(Number(order.total_amount??0)*100);
        const paid=Math.round(Number(order.total_paid_amount??0)*100);
        const currency=order.currency??order.currency_id;
        const verified=String(order.id)===payment.provider_order_id&&
          String(order.external_reference)===payment.id&&
          order.status==="processed"&&order.status_detail==="accredited"&&
          currency==="BRL"&&Number.isSafeInteger(expected)&&expected>0&&
          charged===expected&&paid>=expected&&order.live_mode!==false;
        if(!verified)continue;
        const {error:updatePaymentError}=await admin.from("payments").update({
          status:"approved",user_id:user.id,updated_at:new Date().toISOString()
        }).eq("id",payment.id).eq("status","pending").is("user_id",null);
        if(updatePaymentError)throw updatePaymentError;
      }catch(e){console.error("Não foi possível conciliar o pedido:",e);}
    }
  }
  const {data:orders,error:queryError}=await admin.from("payments").select("id,course_id,user_id,provider_order_id,raw_payload").eq("status","approved").eq("buyer_email",email);
  if(queryError)throw queryError;
  let count=0;
  for(const order of orders??[]){
   if(order.raw_payload?.payment_environment!=="production" || order.raw_payload?.purchase_type!=="course")continue;
   if(order.user_id&&order.user_id!==user.id)continue;
   if(!order.course_id)continue;
   if(!order.user_id){
    const {data:updated,error:updateError}=await admin.from("payments").update({user_id:user.id,updated_at:new Date().toISOString()}).eq("id",order.id).is("user_id",null).select("id");
    if(updateError)throw updateError;
    if(!updated?.length)continue;
   }
   const {error:enrollError}=await admin.from("enrollments").upsert({user_id:user.id,course_id:order.course_id,status:"active",payment_id:order.provider_order_id??String(order.id),updated_at:new Date().toISOString()},{onConflict:"user_id,course_id"});
   if(enrollError)throw enrollError;
   count++;
  }
  return send({ok:true,activated:count});
 }catch(e){console.error("claim-purchases",e);return send({error:"Não foi possível verificar as compras agora."},500);}
});