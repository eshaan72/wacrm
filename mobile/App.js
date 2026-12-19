import React,{useState,useEffect} from 'react'
import {View,Text,TextInput,Pressable,FlatList,KeyboardAvoidingView,Platform,BackHandler,Alert,StatusBar,StyleSheet,ScrollView,Linking} from 'react-native'
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context'
import {signIn,logout,inbox,thread,save} from './api'
import {pending,encode,eventFor,day} from './workflow.mjs'

function openAccountPage(path){
  const url='https://wacrm-gamma-amber.vercel.app/'+path
  Linking.openURL(url).catch(()=>Alert.alert('Could not open browser','Open '+url+' in your browser.'))
}

const title=r=>r.contact?.name||r.contact?.phone||'Customer'
const stamp=t=>t?new Date(t).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):''
function Button({label,onPress,active=false,disabled=false}){
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({pressed})=>[s.button,active&&{backgroundColor:'#142a36'},(pressed||disabled)&&{opacity:0.55}]}>
    <Text style={{color:active?'white':'#163746',fontWeight:'600'}}>{label}</Text></Pressable>
}
export default function App(){
  return <SafeAreaProvider><SafeAreaView style={{flex:1,backgroundColor:'#f6f7f5'}}>
    <StatusBar barStyle="dark-content"/><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}><Workspace/></KeyboardAvoidingView>
  </SafeAreaView></SafeAreaProvider>
}
function Workspace(){
  const [email,E]=useState(''),[password,P]=useState(''),[me,M]=useState(null)
  const [data,D]=useState({rows:[],team:[],notes:[]}),[row,R]=useState(null),[items,I]=useState([])
  const [filter,F]=useState('All'),[q,Q]=useState(''),[note,N]=useState(''),[busy,B]=useState(false)
  const [error,X]=useState('')
  async function run(fn){
    if(busy)return
    B(true);X('')
    try{await fn()}catch(e){X(e.message||'Check your connection.')}finally{B(false)}
  }
  function back(){if(!busy){R(null);I([]);N('');X('')}}
  useEffect(()=>{
    if(!row)return
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{back();return true})
    return ()=>sub.remove()
  },[row,busy])
  const tasks=pending(data.notes)
  const owner=id=>id===me?.user_id?'You':data.team.find(p=>p.user_id===id)?.full_name||(id?'Assigned':'Unassigned')
  const refresh=()=>run(async()=>{D(await inbox(me));if(row)I(await thread(me,row))})
  const banner=<View style={{paddingHorizontal:18}}>{error?<Text accessibilityRole="alert" style={{color:'#af3024',paddingVertical:10}}>{error}</Text>:busy?<Text style={s.muted}>Updating…</Text>:null}</View>
  if(!me)return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1,justifyContent:'center',padding:25,gap:15}}>
    <Text style={s.brand}>FASHION BAY   /   STAFF</Text><Text style={s.heading}>Welcome back</Text>
    <Text style={s.muted}>Use your CRM staff account.</Text>
    <TextInput style={s.input} placeholder="Work email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" value={email} onChangeText={E}/>
    <TextInput style={s.input} placeholder="Password" secureTextEntry autoComplete="current-password" value={password} onChangeText={P}/>
    <Button active label="Sign in" disabled={busy||!email.trim()||!password} onPress={()=>run(async()=>{
      const staff=await signIn(email,password); P(''); M(staff); D(await inbox(staff))
    })}/>
    {banner}
    <Button label="Create Account" disabled={busy} onPress={()=>openAccountPage('signup')}/>
    <Button label="Forgot Password?" disabled={busy} onPress={()=>openAccountPage('forgot-password')}/>
    <Text style={s.muted}>Both forms open in your browser. New accounts need Fashion Bay staff access before signing in here.</Text>
  </ScrollView>
  const due=r=>tasks.get(r.id)?.dueOn
  const rows=data.rows.filter(r=>(filter==='All'||(filter==='Mine'?r.assigned_agent_id===me.user_id:due(r)&&due(r)<=day()))&&
    [title(r),r.contact?.phone,r.last_message_text].some(v=>v?.toLowerCase().includes(q.trim().toLowerCase())))
  if(filter==='Due')rows.sort((a,b)=>due(a).localeCompare(due(b)))
  const write=kind=>run(async()=>{
    const date=kind==='followup'?day(1):null
    await save(me,row,encode(kind,note,date,row.id,me.account_role))
    N('');Alert.alert('Saved',date?'Follow-up scheduled for '+date:'Customer history updated.')
    D(await inbox(me));I(await thread(me,row))
  })
  if(row)return <>
    <View style={s.bar}><Button label="‹ Inbox" onPress={back}/><Button label="Refresh" onPress={refresh}/></View>
    <View style={s.pad}><Text style={s.heading}>{title(row)}</Text>
      <Text style={s.muted}>{owner(row.assigned_agent_id)} · {row.status}{due(row)?' · Due '+due(row):''}</Text>
      {/^\+?[0-9]{7,15}$/.test(row.contact?.phone||'')&&<Button label={'Call '+row.contact.phone} onPress={()=>Linking.openURL('tel:'+row.contact.phone).catch(()=>X('Calling unavailable'))}/>}
    </View>{banner}
    <FlatList data={items} inverted={items.length>0} keyExtractor={x=>x.id} onRefresh={refresh} refreshing={busy}
      ListEmptyComponent={<Text style={s.pad}>No messages or notes yet.</Text>}
      renderItem={({item})=>{
        const e=eventFor(item), internal=!!item.note_text
        return <View style={[s.card,internal?{backgroundColor:'#fff1d5'}:item.sender_type==='customer'?{marginRight:45}:{marginLeft:45,backgroundColor:'#deeee9'}]}>
          <Text style={s.muted}>{internal?'Internal · '+owner(item.user_id):item.sender_type} · {stamp(item.created_at)}</Text>
          <Text selectable style={s.body}>{e?[e.kind,e.detail,e.dueOn].filter(Boolean).join(' · '):item.note_text||item.content_text||'['+item.content_type+']'}</Text></View>
      }}/>
    {['admin','agent','owner'].includes(me.account_role)&&<View style={s.pad}>
      <TextInput style={s.input} placeholder="Internal note · never sent to customer" maxLength={500} value={note} onChangeText={N}/>
      <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:7}}>
        {row.status!=='closed'&&<Button active label="Follow up tomorrow" disabled={busy} onPress={()=>write('followup')}/>}
        {due(row)&&<Button label="Mark done" disabled={busy||!!note.trim()} onPress={()=>write('done')}/>}
        {['product','stock','payment'].map(k=><Button key={k} label={'Log '+k} disabled={busy||!note.trim()} onPress={()=>write(k)}/>)}
      </ScrollView></View>}
  </>
  return <>
    <View style={s.bar}><Text style={s.brand}>FASHION BAY</Text><Button label="Sign out" disabled={busy} onPress={()=>{logout(me);M(null);D({rows:[],notes:[],team:[]});Q('');E('');F('All');X('')}}/></View>
    <View style={s.pad}><Text style={s.heading}>Inbox</Text>
      <TextInput style={s.input} placeholder="Search recent chats or phone numbers" value={q} onChangeText={Q}/>
      <View style={{flexDirection:'row',gap:8}}>{['All','Mine','Due'].map(k=><Button key={k} label={k} active={filter===k} onPress={()=>F(k)}/>)}</View>
      <Text style={s.muted}>Latest 250 chats · Pull to refresh{data.notes.length===1000?' · Older tasks may be missing':''}</Text></View>{banner}
    <FlatList data={rows} refreshing={busy} onRefresh={refresh} keyExtractor={r=>r.id}
      ListEmptyComponent={<View style={s.pad}><Text>No matches in recent chats.</Text><Button label="Refresh" onPress={refresh}/></View>}
      renderItem={({item:r})=><Pressable style={s.card} disabled={busy} onPress={()=>run(async()=>{const history=await thread(me,r);R(r);I(history)})}>
        <Text style={s.name}>{title(r)}</Text><Text numberOfLines={2} style={s.body}>{r.last_message_text||'Open history'}</Text>
        <Text style={s.muted}>{owner(r.assigned_agent_id)} · {stamp(r.last_message_at)}</Text>
        {due(r)&&<Text style={{color:'#984619'}}>Due {due(r)} · {tasks.get(r.id).detail}</Text>}</Pressable>}/>
  </>
}
const s=StyleSheet.create({
  pad:{paddingHorizontal:18,paddingVertical:10,gap:9},
  bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:18,paddingTop:8},
  brand:{fontSize:15,fontWeight:'800',letterSpacing:2,color:'#126451'},
  heading:{fontSize:29,fontWeight:'700',color:'#142a36'},
  name:{fontSize:17,fontWeight:'700',color:'#142a36'},
  body:{fontSize:16,lineHeight:22,color:'#233943'},
  muted:{fontSize:13,color:'#52636a'},
  button:{minHeight:44,justifyContent:'center',alignItems:'center',paddingHorizontal:15,borderRadius:12,backgroundColor:'#e1eae8'},
  input:{fontSize:16,padding:13,borderRadius:12,backgroundColor:'white',borderWidth:1,borderColor:'#dae2df',color:'#142a36'},
  card:{marginHorizontal:16,marginVertical:4,padding:15,gap:5,borderRadius:15,backgroundColor:'white'}
})
