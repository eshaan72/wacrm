export function day(offset=0, now=Date.now()){
  return new Date(now+19800000+offset*86400000).toISOString().slice(0,10)
}
export function eventFor(note){
  const s=note.note_text
  if(!s?.startsWith('FBWF1:'))return null
  try{return JSON.parse(s.replace(/^FBWF1:(followup:)?/,''))}catch{return null}
}
export function pending(notes){
  const seen=new Set(), result=new Map()
  for(const n of notes){
    const e=eventFor(n)
    if(!e?.conversationId||!['followup','done'].includes(e.kind)||seen.has(e.conversationId))continue
    seen.add(e.conversationId)
    if(e.kind==='followup'&&e.dueOn)result.set(e.conversationId,e)
  }
  return result
}
export function encode(kind,detail,dueOn,conversationId,role){
  if(!['agent','admin','owner'].includes(role))throw Error('Read-only account')
  if(!['followup','done','product','stock','payment'].includes(kind))throw Error('Invalid action')
  if(!['done','followup'].includes(kind)&&!detail.trim())throw Error('Enter a note first')
  return 'FBWF1:'+(['done','followup'].includes(kind)?'followup:':'')+
    JSON.stringify({kind,detail:detail.trim(),dueOn,conversationId,role})
}
