import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async(req:Request)=>{
 const callerOrigin = req.headers.get("origin");
 const origin = callerOrigin === NEW_SITE ? NEW_SITE : OLD_SITE;

const headers = {"Access-Control-Allow-Origin": origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"apikey,content-type,authorization,x-client-info","Content-Type":"application/json;charset=utf-8"};
const json = (data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});

 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST" || req.headers.get("origin")!==origin)return json({error:"Origem não autorizada."},403);
 const length=Number(req.headers.get("content-length")||0);
 if(length>12000)return json({error:"Mensagem muito longa."},413);
 let body:Record<string,unknown>;
 try{body=await req.json();}catch{return json({error:"Dados inválidos."},400);}
 const name=String(body.name||"").trim().slice(0,121);
 const email=String(body.email||"").trim().toLowerCase().slice(0,255);
 const subject=String(body.subject||"").trim().slice(0,121);
 const message=String(body.message||"").trim().slice(0,4001);
 if(body.website)return json({ok:true});
 if(name.length<2||name.length>120|| !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || subject.length<2||subject.length>120||message.length<10||message.length>4000)return json({error:"Revise os dados do formulário."},400);
 try{
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const clientIp=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
  const salt=Deno.env.get("CONTACT_RATE_LIMIT_SALT")||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const bytes=new TextEncoder().encode(salt+"|"+clientIp);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(n=>n.toString(16).padStart(2,"0")).join("");
  const since=new Date(Date.now()-60*60*1000).toISOString();
  const {count,error:rateError}=await db.from("contact_messages").select("id",{head:true,count:"exact"}).eq("ip_hash",hash).gte("created_at",since);
  if(rateError)throw rateError;
  if((count||0)>=5)return json({error:"Limite de mensagens atingido. Tente novamente mais tarde."},429);
  const {error:insertError}=await db.from("contact_messages").insert({name,email,subject,message,ip_hash:hash});
  if(insertError)throw insertError;
  const key=Deno.env.get("RESEND_API_KEY");
  const from=Deno.env.get("CONTACT_FROM_EMAIL");
  // E-mail automático é opcional: só envia com domínio remetente verificado e chave configurados.
  if(key&&from){
    try{
      const response=await fetch("https://api.resend.com/emails",{
        method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
        body:JSON.stringify({from,to:["systemsnfs@gmail.com"],reply_to:email,subject:"[Legion Academy] "+subject,text:"Nome: "+name+"\nE-mail: "+email+"\nAssunto: "+subject+"\n\n"+message})
      });
      if(!response.ok)console.error("Contact email notification failed",response.status);
    }catch(e){console.error("Contact email notification error",e);}
  }
  return json({ok:true});
 }catch(e){console.error("contact-submit failed",e);return json({error:"Não foi possível enviar a mensagem agora. Tente novamente."},500);}
});