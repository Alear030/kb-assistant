import { nextTick } from 'vue'
import tools from './pageTools.json'
import { parseSource, toAnchor, toReference } from './references.js'
import { createPageTools } from './pageActions.js'
import { serverUploads } from './uploads.js'
import { createActivity, acceptActivity, endActivity } from './activity.js'
import { stillWithdrawn } from './progress.js'

async function request(path, body, method=body?'POST':'GET', headers={}) {
  const r=await fetch('/api/'+path,{method,cache:'no-store',
    headers:body?{'Content-Type':'application/json'}:headers,body:body?JSON.stringify(body):undefined})
  const data=await r.json().catch(()=>({}))
  if (!r.ok || !Object.keys(data).length) throw Object.assign(Error(data.error || '助手服务暂时不可用，请检查连接。'),{status:r.status,login:data.login})
  return data
}

export function connectAssistant(kb) {
  const {state, session}=kb
  let sourceId=0, view=0
  const running=new Map()
  const cancelling=new Map()
  const page=createPageTools(kb,openSource)
  const active=turn => running.get(turn.item.id)===turn

  async function openSource(value,valid=()=>true) {
    const ref=typeof value==='string' ? parseSource(value) : value
    if (!ref?.doc || !ref.source_version) throw Error('缺少原文标识或版本。')
    const id=++sourceId
    const owner=session.value
    if (owner.file) throw Error('当前是临时文件会话，请切换到知识库。')
    // Recheck scope and version at the server even when the tab has an older copy.
    const doc=await request('kb/reader',{doc:ref.doc,source_version:ref.source_version})
    const target=toAnchor(doc,ref)
    if (!valid() || owner!==session.value || id!==sourceId) throw Error('操作已取消，未切换原文。')
    state.remoteDocs=[...state.remoteDocs.filter(d=>d.id!==doc.id || d.source_version!==doc.source_version),doc]
    if (!kb.showSource(target)) throw Error('原文定位失败。')
    await nextTick()
    return target
  }

  function openLink(link) {
    const owner=session.value
    const revision=view
    return openSource(link).catch(e=>{if (owner===session.value && revision===view) state.error=e.message})
  }

  async function catalog() {
    if (!state.agent || state.loadingLibrary) return
    state.loadingLibrary=true
    state.catalogError=''
    try {
      const docs=[]
      let cursor=null
      do {
        const page=await request('kb/catalog',{cursor})
        docs.push(...page.items.map(d=>({...d,title:d.name})))
        cursor=page.next
      } while (cursor && state.showLibrary)
      state.catalog=docs
    } catch(e) {state.catalogError=e.message}
    finally {state.loadingLibrary=false}
  }

  function hashChange() {
    if (location.hash.startsWith('#source?')) {
      if (session.value.file) kb.newChat()
      openLink(location.href)
    }
  }

  async function init(pass='') {
    state.connecting=true
    try {
      const headers={'X-KB-UI':'1'}
      if (pass) headers.Authorization='Basic '+btoa('kb:'+pass)
      const meta=await request('kb/info',null,'GET',headers)
      if (meta.ok) {
        state.login=false
        state.error=''
        state.agent=meta
        state.sessions=state.sessions.filter(s=>!s.seeded)
        state.offline=false
        if (state.showLibrary) await catalog()
        if (location.hash==='#reading' && meta.library!=='baseline' && !session.value.target) {
          await catalog()
          const doc=state.catalog.find(d=>d.id==='attendance')
          if (doc) await openLink({doc:doc.id,source_version:doc.source_version,sid:'attendance-2'})
        }
      }
    } catch (err) {
      if (err.login || state.login) {
        state.login=true
        state.error=err.login ? (pass?'口令不正确，请使用本次启动时的口令。':'') : '服务暂时不可用，请稍后再试。'
        return
      }
      state.agent=null
      state.offline=true
      state.error='助手服务未连接。请检查本机服务，或打开独立演示页。'
    } finally { state.connecting=false }
    hashChange()
    window.addEventListener('hashchange',hashChange)
  }

  function finish(turn,error='',cancelled=false) {
    if (!active(turn)) return
    clearTimeout(turn.timer)
    turn.stream?.close()
    const log=turn.message.activity
    if (error) log.error=error==='Failed to fetch'?'连接中断，请检查网络后重试。':error
    endActivity(log,cancelled?'cancelled':error?'error':'done')
    running.delete(turn.item.id)
    turn.item.pending=false
    turn.item.unread=session.value!==turn.item && !cancelled
  }

  function leave() {
    ++view
    ++sourceId
    page.clear()
  }

  function stop(item=session.value,reason='') {
    if (item===session.value) leave()
    const turn=running.get(item.id)
    if (!turn) return
    finish(turn,reason,!reason)
    if (turn.path) {
      const cancelled=Promise.resolve(turn.post).catch(()=>{}).then(()=>request(turn.path+'/cancel',{}))
        .catch(()=>{
          turn.message.activity.error='页面已停止，未收到服务端取消确认。'
          turn.item.remoteId=null
        })
      cancelling.set(turn.item.id,cancelled)
      cancelled.finally(()=>{if(cancelling.get(item.id)===cancelled) cancelling.delete(item.id)})
    }
  }
  function stopAll() {
    for (const turn of running.values()) stop(turn.item)
  }

  function attach(turn) {
    const stream=turn.stream=new EventSource('/api/'+turn.path+'/events?executor=1')
    function listen(name, fn) {
      stream.addEventListener(name,event=>{
        if (!active(turn)) return
        const data=JSON.parse(event.data)
        if (name!=='StreamReady' && (data.session_id!==turn.item.remoteId || data.round!==turn.round)) return
        Promise.resolve(fn(data)).catch(err=>{
          if (!active(turn)) return
          if ([403,404].includes(err.status)) turn.item.remoteId=null
          finish(turn,err.message)
        })
      })
    }
    const receipts=new Map()
    let queue=Promise.resolve()
    function handle(call) {
      if (!active(turn) || call.executor && call.executor!==turn.executor) return
      const executor=turn.executor
      const id=call.tool_call_id
      if (!receipts.has(id)) {
        const revision=view
        const run=queue.then(async()=>{
          try {
            // Knowledge tools may continue in the background. Browser calls must own this view.
            const valid=()=>active(turn) && executor===turn.executor && session.value===turn.item && revision===view
            if (!valid()) throw Error('用户已切换会话，未操作页面。请继续根据已有资料回答，并提供原文链接。')
            const content=await page.execute(call.tool_call_name,call.arguments,valid)
            return {content,is_error:false}
          } catch(e) { return {content:{error:e.message},is_error:true} }
        })
        receipts.set(id,run)
        queue=run
      }
      return receipts.get(id).then(async result=>{
        if (!active(turn) || executor!==turn.executor) return
        await request(turn.path+'/tool_results',{executor,tool_call_id:id,...result})
      })
    }
    listen('StreamReady',async data=>{
      clearTimeout(turn.timer)
      turn.timer=null
      turn.executor=data.executor
      if (!turn.sent) {
        turn.sent=true
        turn.round=data.round
        turn.post=request(turn.path+'/messages',{content:turn.message.question,context:turn.context})
        await turn.post
      } else {
        for (const call of data.pending_client_calls || []) await handle(call)
      }
    })
    listen('ClientToolCall',data=>handle(data.content))
    for (const event of ['ModelStart','ThinkingStart','ThinkingEnd','AssistantContent','StreamEnd',
      'AssistantToolCallUpdate','SystemError','LoopEnd']) {
      listen(event,data=>{
        acceptActivity(turn.message,data)
        if (event==='LoopEnd') finish(turn)
      })
    }
    stream.onerror=()=>{
      if (!active(turn) || turn.timer) return
      turn.timer=setTimeout(()=>{
        if (active(turn)) stop(turn.item,'连接中断，请重新发送。')
      },10000)
    }
  }

  async function start(turn) {
    try {
      await cancelling.get(turn.item.id)
      if (!active(turn)) return
      if (!turn.item.remoteId) {
        const data=await request('sessions',{client_tools:tools})
        if (!active(turn)) {
          await request('sessions/'+data.session_id,null,'DELETE')
          return
        }
        turn.item.remoteId=data.session_id
      }
      turn.path='sessions/'+turn.item.remoteId
      attach(turn)
    } catch(e) { if (active(turn)) finish(turn,e.message) }
  }

  function ask(item,question,quotes,originalContext) {
    const context=originalContext || {}
    const doc=kb.location.value?.doc
    if (!originalContext && doc) {
      context.current={doc:doc.id,title:doc.title,sid:item.target.sid,source_version:doc.source_version}
    }
    if (!originalContext && item.attachment) context.attachment={...item.attachment}
    if (!originalContext && quotes.length) {
      const selections=quotes.map(ref=>{
        const hit=kb.resolveHere(ref)
        return {...toReference(hit.doc,ref),name:hit.doc.title,title:hit.section.title,version:hit.doc.version,text:hit.text}
      })
      context.selection=selections.length===1?selections[0]:selections
    }
    delete context.withdrawn
    const withdrawn=stillWithdrawn(item)
    if (withdrawn.length) context.withdrawn=withdrawn
    const attached=item.attachment && !item.messages.some(m=>m.attached===item.attachment.name) ? item.attachment.name : ''
    item.messages.push({agent:true,attached,question,quotes,context,answer:'',refs:[],activity:createActivity(state.agent)})
    const turn={item,message:item.messages.at(-1),context}
    running.set(item.id,turn)
    page.clear()
    start(turn)
  }

  async function forget(item) {
    await cancelling.get(item.id)
    if (item.remoteId) request('sessions/'+item.remoteId,null,'DELETE').catch(()=>{state.error='会话已从本页移除，服务端删除未确认。'})
  }
  function dispose() {
    stopAll()
    leave()
    window.removeEventListener('hashchange',hashChange)
  }
  const uploads=serverUploads(request,'kb')
  return {uploads,init,dispose,ask,stop,stopAll,leave,forget,openLink,catalog,page}
}
