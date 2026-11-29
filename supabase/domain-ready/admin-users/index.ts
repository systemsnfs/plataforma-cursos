import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async (req:Request) => {
 const callerOrigin = req.headers.get("origin");
 const origin = callerOrigin === NEW_SITE ? NEW_SITE : OLD_SITE;

const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin"
};
const response = (obj:unknown, status=200) => new Response(JSON.stringify(obj),{status,headers:cors});
const validEmail=(value:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)&&value.length<=254;
const validRole=(value:unknown):value is "student"|"admin"=>value==="student"||value==="admin";


 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST" || req.headers.get("origin")!==origin)return response({error:"Solicitação não permitida."},403);
 try{
  const authorization=req.headers.get("authorization")||"";
  const token=authorization.startsWith("Bearer ")?authorization.substring(7).trim():"";
  if(!token)return response({error:"Autenticação obrigatória."},401);
  const url=Deno.env.get("SUPABASE_URL");
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anonKey||!serviceKey)throw Error("Supabase configuration missing");
  const verify=createClient(url,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await verify.auth.getUser(token);
  if(authError||!user||!user.email_confirmed_at)return response({error:"Faça login com um e-mail confirmado."},401);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:operator,error:operatorError}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
  if(operatorError||!operator||operator.role!=="admin"||operator.active!==true)return response({error:"Somente administradores ativos podem gerenciar usuários."},403);

  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=="object")return response({error:"Dados inválidos."},400);
  const action=body.action;
  if(action==="list"){
   const users:any[]=[];
   for(let page=1;page<=10;page++){
    const {data,error}=await admin.auth.admin.listUsers({page,perPage:200});
    if(error)throw error;
    const batch=data?.users||[];
    users.push(...batch);
    if(batch.length<200)break;
   }
   const {data:profiles,error:profilesError}=await admin.from("profiles")
     .select("id,full_name,role,active,created_at").order("created_at",{ascending:false}).limit(2000);
   if(profilesError)throw profilesError;
   const profileMap=new Map((profiles||[]).map(p=>[p.id,p]));
   const list=users.map(u=>{
     const p=profileMap.get(u.id);
     return {id:u.id,email:u.email||"",full_name:p?.full_name||u.user_metadata?.full_name||"",
      role:p?.role||"student",active:p?.active!==false,
      invited_at:u.invited_at||null,confirmed:!!u.email_confirmed_at,
      created_at:u.created_at};
   }).sort((a,b)=>b.created_at.localeCompare(a.created_at));
   return response({users:list,partial:users.length>=2000});
  }
  if(action==="invite"){
   const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
   const name=typeof body.name==="string"?body.name.trim():"";
   const role=body.role;
   if(!validEmail(email)||name.length<2||name.length>120||!validRole(role)){
     return response({error:"Informe nome, e-mail válido e tipo de acesso."},400);
   }
   // Admin logado pode autorizar um convite por prazo curto, mesmo sem compra.
   // Sem esta autorização o Auth bloqueia cadastros sem pagamento aprovado.
   const {error:allowError}=await admin.from("signup_admin_invitations").upsert({
     email,expires_at:new Date(Date.now()+10*60*1000).toISOString()
   },{onConflict:"email"});
   if(allowError)throw allowError;
   const {data:invited,error:inviteError}=await admin.auth.admin.inviteUserByEmail(email,{
     redirectTo:(origin === NEW_SITE ? NEW_SITE + "/definir-senha.html" : OLD_SITE + "/plataforma-cursos/definir-senha.html"),
     data:{full_name:name}
   });
   // O registro da autorização é temporário: removemos após a tentativa.
   const {error:clearAllowError}=await admin.from("signup_admin_invitations").delete().eq("email",email);
   if(clearAllowError)console.warn("A autorização temporária expirará automaticamente.",clearAllowError.message);
   if(inviteError){
     const detail=inviteError.message?.toLowerCase()||"";
     if(detail.includes("already")||detail.includes("registered")||detail.includes("exists"))
       return response({error:"Este e-mail já possui uma conta. Altere a função na lista de usuários."},409);
     console.error("admin-users invite:",inviteError);
     return response({error:"Não foi possível enviar o convite. Verifique o serviço de e-mail do Supabase e tente novamente."},502);
   }
   const id=invited.user?.id;
   if(!id)throw Error("Invite returned no user");
   const {error:profileError}=await admin.from("profiles").upsert({
     id,full_name:name,role,active:true
   },{onConflict:"id"});
   if(profileError){
     console.error("Invite created but profile update failed:",profileError);
     return response({error:"Convite enviado, mas não foi possível aplicar a permissão. Atualize a lista de usuários antes de continuar."},500);
   }
   return response({success:true,message:"Convite enviado. O usuário receberá um e-mail para definir sua senha."});
  }
  if(action==="resend-invite"){
   const id=typeof body.user_id==="string"?body.user_id:"";
   if(!/^[0-9a-f-]{36}$/i.test(id))return response({error:"Usuário inválido."},400);
   const {data:account,error:accountError}=await admin.auth.admin.getUserById(id);
   const target=account?.user;
   if(accountError||!target)return response({error:"Usuário não encontrado."},404);
   if(target.email_confirmed_at)return response({error:"Este usuário já confirmou o e-mail. Ele pode entrar normalmente ou recuperar sua senha."},409);
   if(!target.invited_at)return response({error:"Este usuário não possui convite pendente. Utilize a recuperação de senha ou o cadastro padrão."},409);
   if(!target.email||!validEmail(target.email))return response({error:"O usuário não possui um e-mail válido."},400);
   // Envia um novo link de acesso ao usuário EXISTENTE, sem recriar a conta e
   // sem tocar nas permissões já atribuídas. O link direciona à tela de senha.
   const {error:resendError}=await verify.auth.signInWithOtp({
    email:target.email,
    options:{
     shouldCreateUser:false,
     emailRedirectTo:(origin === NEW_SITE ? NEW_SITE + "/definir-senha.html" : OLD_SITE + "/plataforma-cursos/definir-senha.html")
    }
   });
   if(resendError){
    console.error("admin-users resend invite:",resendError);
    const code=String(resendError.code||"");
    if(code.includes("rate_limit")||resendError.status===429)
     return response({error:"Muitas solicitações de e-mail. Aguarde alguns minutos e tente novamente."},429);
    return response({error:"O Supabase não conseguiu enviar o e-mail. Verifique a configuração de autenticação e tente novamente."},502);
   }
   return response({success:true,message:"Novo e-mail de acesso solicitado para "+target.email+". O usuário poderá definir sua senha pelo link recebido."});
  }
  if(action==="delete-user"){
   const id=typeof body.user_id==="string"?body.user_id:"";
   if(!/^[0-9a-f-]{36}$/i.test(id)||body.confirmation!=="EXCLUIR")
    return response({error:"Confirmação de exclusão inválida."},400);
   if(id===user.id)return response({error:"Você não pode excluir a conta que está usando."},403);
   const {data:account,error:accountError}=await admin.auth.admin.getUserById(id);
   const targetUser=account?.user;
   if(accountError||!targetUser)return response({error:"Usuário não encontrado."},404);
   const {data:targetProfile,error:profileError}=await admin.from("profiles")
      .select("id,role,active").eq("id",id).maybeSingle();
   if(profileError)throw profileError;
   if(targetProfile?.role==="admin"&&targetProfile.active===true){
     const {count,error:countError}=await admin.from("profiles")
       .select("id",{head:true,count:"exact"}).eq("role","admin").eq("active",true);
     if(countError)throw countError;
     if((count||0)<=1)return response({error:"Não é possível excluir o último administrador ativo."},409);
   }
   // A exclusão definitiva no Auth propaga cascatas para perfil, matrículas
   // e comentários. Os pagamentos existentes preservam o histórico sem usuário.
   const {error:deleteError}=await admin.auth.admin.deleteUser(id);
   if(deleteError){
     console.error("admin-users delete user:",deleteError);
     return response({error:"Não foi possível excluir esta conta. Verifique se há registros vinculados que impedem a exclusão."},409);
   }
   return response({success:true,message:"Usuário excluído definitivamente. Os acessos vinculados à conta também foram removidos."});
  }
  if(action==="set-role"){
   const id=typeof body.user_id==="string"?body.user_id:"";
   const role=body.role;
   if(!/^[0-9a-f-]{36}$/i.test(id)||!validRole(role))return response({error:"Usuário ou função inválidos."},400);
   if(id===user.id)return response({error:"Não é permitido alterar seu próprio nível de acesso."},403);
   const {data:target,error:targetError}=await admin.from("profiles").select("id,role,active").eq("id",id).maybeSingle();
   if(targetError||!target)return response({error:"Usuário não encontrado."},404);
   if(target.role==="admin"&&role==="student"){
     const {count,error:countError}=await admin.from("profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("active",true);
     if(countError)throw countError;
     if((count||0)<=1)return response({error:"A plataforma precisa manter ao menos um administrador ativo."},409);
   }
   const {data:updated,error:updateError}=await admin.from("profiles")
     .update({role}).eq("id",id).select("id,role").single();
   if(updateError||!updated)throw updateError||Error("Update failed");
   return response({success:true,message:role==="admin"?"Usuário promovido a administrador.":"Permissão de administrador removida."});
  }
  return response({error:"Ação não reconhecida."},400);
 }catch(e){
  console.error("admin-users unexpected:",e);
  return response({error:"Não foi possível concluir a solicitação."},500);
 }
});