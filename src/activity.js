// Fold stream updates into this answer's run. No inferred plans or synthetic tool calls.
const names = {
  kb_search:'搜索资料', kb_list:'统计与列举', kb_get_card:'查看资料卡和目录',
  kb_find:'文内查找', kb_read_section:'阅读原文', page_observe:'观察页面',
  kb_upload:'上传资料', kb_update:'更新资料', kb_save_as:'另存资料',
  page_move:'移动指针', page_click:'点击控件', page_scroll:'滚动页面',
  goto:'跳转定位', page_highlight:'高亮原文'
}

export function duration(ms) {
  if (!Number.isFinite(ms)) return '—'
  if (ms < 1000) return Math.max(0,Math.round(ms))+' ms'
  return (ms/1000).toFixed(1)+' 秒'
}

export function createActivity(meta,now=Date.now()) {
  return {state:'active',start:now,model:meta?.model,thinking:meta?.thinking,items:[],
    lastSeq:0,elapsed:null,firstText:null,error:''}
}

export const callsOf = log => log.items.filter(item=>item.type==='tool')
export const modelsOf = log => log.items.filter(item=>item.type==='model')
export const toolKey = name => name.replace(/^(?:mcp__[^_]+__)?alear030_/,'')
export const toolName = call => names[toolKey(call.name)] || call.name

export function toolHint(call) {
  const a=call.input || {}, b=call.output || {}
  if (call.state==='error') return call.error?.message || b.message || '调用失败'
  switch (toolKey(call.name)) {
    case 'kb_search': return [a.goal,b.items && '返回 '+b.items.length+' 篇'].filter(Boolean).join(' · ')
    case 'kb_list': return [Object.values(a.filters || {}).join('、'),Number.isInteger(b.total)?b.total+' 篇':''].filter(Boolean).join(' · ')
    case 'kb_find': return [a.text,Number.isInteger(b.total)?b.total+' 处':''].filter(Boolean).join(' · ')
    case 'kb_read_section':
    case 'kb_get_card': return [b.name || a.doc,b.title || a.sid].filter(Boolean).join(' · ')
    case 'kb_upload': return b.stored ? '已入库' : ({same:'库里已有一致内容',outdated:'与旧版内容一致',version:'未入库，已有相近资料',failed:'未入库，查重没有返回'})[b.relation]
    case 'kb_update':
    case 'kb_save_as': return b.document?.title
    case 'page_observe': return b.current?.title || ({chat:'对话',library:'资料库',reader:'阅读区'})[b.page]
    case 'page_click': return b.clicked || a.target
    case 'page_scroll': return Number.isFinite(b.delta)?'实际滚动 '+b.delta+' px':a.area
    case 'goto': return ({chat:'对话',library:'资料库',reader:'阅读区'})[b.page || a.page] || (b.opened?.sid || a.sid ? '指定章节' : '指定资料')
    default: return b.actual || a.text || a.target
  }
}

export function usageOf(log) {
  const requests=modelsOf(log)
  const models=requests.filter(m=>m.state!=='processing')
  const total=k=>models.length && models.every(m=>Number.isFinite(m.usage?.[k]))
    ? models.reduce((s,m)=>s+m.usage[k],0) : null
  const input=total('input'),output=total('output')
  const units=new Set(models.map(m=>m.usage?.currency))
  const sameUnit=units.size===1
  return {input,output,total:total('total') ?? (input!=null && output!=null ? input+output : null),
    reasoning:total('reasoning'),cost:sameUnit?total('cost'):null,listCost:sameUnit?total('list_cost'):null,
    unit:sameUnit ? models[0]?.usage?.currency : undefined,requests:requests.length,finished:models.length}
}

export function endActivity(log,state,now=Date.now()) {
  if (log.state!=='active') return
  log.state=state
  log.elapsed??=now-log.start
  for (const entry of log.items) {
    if (entry.state==='processing' || entry.state==='waiting') entry.state=state==='cancelled'?'cancelled':'incomplete'
  }
}

// 后面还有动作的文字属于过程说明，留在它出现的位置，最终回答只放最后一段
function keepNote(message,item) {
  const text=message.answer.trim()
  if (text && item) item.note=[item.note,text].filter(Boolean).join('\n\n')
  message.answer=''
}

export function acceptActivity(message,frame,now=Date.now()) {
  const log=message.activity
  if (!log || log.state!=='active') return
  const {event,stream_id:id,seq,content:c={}}=frame
  if (seq && seq<=log.lastSeq) return
  if (seq) log.lastSeq=seq
  if (event==='LoopEnd') {
    log.elapsed=c.duration_ms
    if (log.state==='active' && !log.error && !message.answer.trim()) log.error='这次没有收到回答。'
    endActivity(log,log.error?'error':'done',now)
    return
  }
  if (event==='SystemError') {
    log.error=c.message || '模型请求失败。'
    if (c.code==='cancelled') endActivity(log,'cancelled',now)
    return
  }
  if (event==='AssistantToolCallUpdate') {
    if (!c.tool_call_id) return
    let item=log.items.find(i=>i.type==='tool' && i.id===c.tool_call_id)
    if (!item) {
      const writer=log.items.find(i=>i.type==='model' && i.id===message.streamId)
      if (writer?.state==='processing') keepNote(message,writer)
      item={type:'tool',id:c.tool_call_id,name:c.tool_call_name || '工具',start:now}
      log.items.push(item)
    }
    item.state=c.tool_call_state
    if (c.tool_call_args!==undefined) item.input=c.tool_call_args
    if (c.model_args!=null) item.proposed=c.model_args
    if (c.tool_call_return!==undefined) item.output=c.tool_call_return
    if (c.tool_call_error) item.error=c.tool_call_error
    if (c.tool_func_ms!=null) item.ms=c.tool_func_ms
    item.truncated=!!c.model_truncated
    return
  }
  if (!id) return
  let item=log.items.find(i=>i.type==='model' && i.id===id)
  if (!item) {
    item={type:'model',id,start:now,state:'processing',phase:'waiting'}
    log.items.push(item)
  }
  if (event==='ThinkingStart') {
    item.phase='thinking'
    item.thinking=true
  } else if (event==='ThinkingEnd') {
    item.phase='waiting'
    item.thinkingMs=c.duration_ms
  } else if (event==='AssistantContent') {
    log.firstText??=now-log.start
    item.phase='writing'
    if (message.streamId!==id) {
      const last=log.items.find(i=>i.type==='model' && i.id===message.streamId)
      keepNote(message,last?.state==='error'?null:last)
      message.streamId=id
    }
    message.answer+=c.message_delta
  } else if (event==='StreamEnd') {
    item.state=c.error?'error':'success'
    item.ms=c.duration_ms
    item.usage=c.usage
    if (c.error) log.error ||= '模型请求失败。'
    if (c.finish_reason==='tool_calls' && message.streamId===id) {
      keepNote(message,item)
      item.phase='waiting'
    }
  }
}
