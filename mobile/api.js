const base='https://bmoplhrcurrmluexlxzu.supabase.co'
const apikey='sb_publishable_d4F3VgCWt2tg6-2pGobMMQ_26rwJuSP'
async function request(path,token,body){
  const response=await fetch(base+path,{
    method:body?'POST':'GET',
    headers:{apikey,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined
  })
  if(!response.ok)throw Error(response.status===401?'Please sign in again.':path.includes('token?')?'Check your email and password.':'CRM request failed ('+response.status+'). Refresh and retry.')
  return response.status===204||response.status===201?null:response.json()
}
export async function signIn(email,password){
  const auth=await request('/auth/v1/token?grant_type=password',null,{email:email.trim(),password})
  const [me]=await request('/rest/v1/profiles?select=account_id,account_role,full_name,user_id&user_id=eq.'+auth.user.id,auth.access_token)
  if(me?.account_id!=='7847febe-a5dd-451c-9a84-0eed2409a901'||!['owner','admin','agent','viewer'].includes(me.account_role)){
    await logout({token:auth.access_token})
    throw Error('Ask your manager to activate your Fashion Bay staff profile.')
  }
  return {...me,token:auth.access_token}
}
export function logout(me){return request('/auth/v1/logout?scope=local',me.token,{}).catch(()=>{})}
export async function inbox(me){
  const get=q=>request('/rest/v1/'+q+'&account_id=eq.'+me.account_id,me.token)
  const [rows,notes,team]=await Promise.all([
    get('conversations?select=id,contact_id,status,last_message_at,last_message_text,assigned_agent_id,contact:contacts(name,phone)&order=last_message_at.desc.nullslast&limit=250'),
    get('contact_notes?select=note_text,created_at&note_text=like.FBWF1:followup:*&order=created_at.desc&limit=1000'),
    get('profiles?select=user_id,full_name')
  ])
  return {rows,notes,team}
}
export async function thread(me,row){
  const [messages,notes]=await Promise.all([
    request('/rest/v1/messages?select=id,content_text,content_type,sender_type,created_at&conversation_id=eq.'+row.id+'&order=created_at.desc&limit=80',me.token),
    request('/rest/v1/contact_notes?select=id,user_id,note_text,created_at&account_id=eq.'+me.account_id+'&contact_id=eq.'+row.contact_id+'&order=created_at.desc&limit=80',me.token)
  ])
  return [...messages,...notes].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))
}
export function save(me,row,note_text){
  return request('/rest/v1/contact_notes',me.token,{account_id:me.account_id,contact_id:row.contact_id,user_id:me.user_id,note_text})
}
