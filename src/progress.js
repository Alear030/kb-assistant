import {callsOf,toolKey,toolName,toolHint} from './activity.js'

const pageTool=key=>key.startsWith('page_') || key==='goto'
const isDoc=key=>['kb_read_section','kb_get_card','kb_find'].includes(key)
const keyOf=row=>toolKey(row.name)
const successful=row=>row.state==='success' && !row.error && !row.output?.error
const docId=row=>row.output?.doc || row.input?.doc
const scope=row=>JSON.stringify([docId(row),row.output?.source_version || row.input?.source_version || row.output?.version])
const evidence=row=>keyOf(row)==='kb_read_section' && successful(row) && !!row.output?.text && !!docId(row)

function pageResult(rows) {
  const ok=rows.filter(successful)
  const has=k=>ok.some(row=>keyOf(row)===k)
  if (ok.some(row=>row.output?.highlighted)) return '已高亮原文'
  if (ok.some(row=>row.output?.opened)) return '已打开原文'
  if (has('page_click')) return '已点击页面控件'
  if (has('page_move')) return '已移动指针'
  if (has('page_scroll')) return '已滚动页面'
  if (has('goto')) return '已切换页面'
  if (has('page_observe')) return '已查看页面'
  return '页面操作'
}

function docLabel(row) {
  return row.output?.name || row.output?.card?.name || row.input?.name || ''
}

// Group for display only. Keep every call, its original order in the log and its exact receipt.
export function groupsOf(log) {
  const groups=new Map()
  for (const row of callsOf(log)) {
    const k=keyOf(row)
    const type=pageTool(k)?'page':isDoc(k)&&docId(row)?'doc':'single'
    const id=type==='page'?'page':type==='doc'?'doc:'+scope(row):'call:'+row.id
    if (!groups.has(id)) groups.set(id,{id,type,rows:[]})
    groups.get(id).rows.push(row)
  }
  return Array.from(groups.values(),g=>{
    const list=g.rows
    const docs=list.find(row=>docLabel(row))
    const count=new Set(list.filter(evidence).map(r=>r.output?.sid || r.input?.sid || r.id)).size
    const card=list.some(r=>keyOf(r)==='kb_get_card' && successful(r))
    const found=list.some(r=>keyOf(r)==='kb_find' && successful(r))
    const fail=list.filter(row=>row.state==='error').length
    const pending=list.some(row=>['processing','waiting'].includes(row.state))
    const label=g.type==='page'?'页面操作':g.type==='doc'?(docs?docLabel(docs):'查阅资料'):toolName(list[0])
    const hint=g.type==='doc'?[card&&'资料卡',count&&count+' 节原文',found&&'文内查找'].filter(Boolean).join(' · '):
      g.type==='page'?list.length+' 次':toolHint(list[0])
    return {...g,label,hint,fail,pending}
  })
}

// 按发生顺序排开：助手说的话，以及两段话之间的操作
export function timelineOf(log) {
  const parts=[]
  for (const item of log.items) {
    if (item.type==='tool') {
      if (parts.at(-1)?.type!=='tools') parts.push({type:'tools',id:'part:'+item.id,rows:[]})
      parts.at(-1).rows.push(item)
    } else if (item.note) parts.push({type:'note',id:'note:'+item.id,text:item.note})
  }
  for (const part of parts) {
    if (part.type==='tools') part.groups=groupsOf({items:part.rows}).map(g=>({...g,id:part.id+'/'+g.id}))
  }
  return parts
}

export const updatesOf = log => callsOf(log).filter(row=>keyOf(row)==='kb_update' && successful(row) && row.output?.document).map(row=>row.output.document)

// 撤回之后本对话又更新过同一份资料，那次撤回就不用再提
export const stillWithdrawn = item => (item.withdrawn || [])
  .filter(w=>!item.messages.slice(w.after).some(m=>m.activity && updatesOf(m.activity).some(d=>d.id===w.doc)))
  .map(({after,...rest})=>rest)

export function resultLabel(rows) {
  const ok=rows.filter(successful)
  const read=new Set(ok.filter(evidence).map(scope)).size
  const last=k=>ok.filter(row=>keyOf(row)===k).at(-1)
  const page=ok.filter(row=>pageTool(keyOf(row)))
  const search=last('kb_search'),list=last('kb_list'),find=last('kb_find')
  const total=list?.output?.total
  let primary=''
  const saved=last('kb_update') || last('kb_save_as'),sent=last('kb_upload')
  if (saved) primary=keyOf(saved)==='kb_update'?'已更新资料':'已另存为新资料'
  else if (sent) primary=sent.output?.stored?'资料已入库':'已查重，资料未入库'
  else if (read) primary='已查阅 '+read+' 份资料'
  else if (find) primary=Number.isInteger(find.output?.total)?'文内找到 '+find.output.total+' 处匹配':'已在文内查找'
  else if (last('kb_get_card')) primary='已查看资料卡'
  else if (search) {
    const n=search.output?.items?.length
    primary=n===0?'未找到匹配资料':n?'找到 '+n+' 份候选资料':'已搜索资料'
  } else if (list) primary=Number.isInteger(total)?'已统计 '+total+' 份资料':'已查看资料清单'
  return [primary,page.length?pageResult(page):''].filter(Boolean).join(' · ') || '查看执行记录'
}

export function currentLabel(log) {
  const running=callsOf(log).filter(c=>c.state==='processing')
  if (running.length) {
    const [first]=running
    const keys=new Set(running.map(keyOf))
    if (keys.size>1) return '正在处理 '+running.length+' 项操作'
    const key=keyOf(first)
    if (key==='kb_read_section' && running.length>1) return '正在阅读 '+running.length+' 个章节'
    const a=first.input || {}
    if (key==='kb_search') return a.goal?'正在搜索 · '+a.goal:'正在搜索资料'
    if (key==='kb_find' && a.text) return '正在文内查找「'+a.text+'」'
    if (key==='kb_upload') return '正在查重'
    if (key==='kb_list') return '正在核对资料清单'
    if (key==='goto') return a.page==='library'?'正在打开资料库':a.page==='chat'?'正在返回对话':'正在打开原文'
    return '正在'+toolName(first)
  }
  const last=log.items.at(-1)
  if (last?.phase==='writing') return ''
  const previous=callsOf(log).at(-1)
  if (previous?.state==='waiting') return '准备'+toolName(previous)
  if (previous?.state==='success') return resultLabel(callsOf(log))+'，正在整理'
  if (previous?.state==='error') return '正在核对未完成的操作'
  return '正在思考'
}

// 助手想读的位置。它有时把章节编号或原文链接填在资料一栏
function placeOf(input={}) {
  const raw=String(input.doc || '')
  const link=raw.includes('#source?') ? new URLSearchParams(raw.split('#source?')[1]) : null
  const inline=!link && raw.includes('#')
  return {doc:link ? link.get('doc') : raw.split(/[@#]/)[0],
    sid:input.sid || link?.get('sid') || (inline ? raw : '')}
}

function covers(later,failed) {
  if (later.name!==failed.name || !successful(later)) return false
  const a=failed.input || {},b=later.input || {}
  const key=keyOf(failed)
  if (key==='kb_upload') return !!a.file && a.file===b.file
  if (key==='kb_update' || key==='kb_save_as') return !!a.check && a.check===b.check
  if (isDoc(key)) {
    const want=placeOf(a),got=placeOf(b)
    const doc=later.output?.doc || got.doc
    const sid=later.output?.sid || got.sid
    return !!want.doc && want.doc===doc && (!want.sid || want.sid===sid) && (key!=='kb_find' || a.text===b.text)
  }
  return JSON.stringify(a)===JSON.stringify(b)
}

// 换了参数但办成了同一件事，不再算未完成；没补上的照样提示
export function unresolved(rows) {
  return rows.filter((row,i)=>row.state==='error' && !rows.slice(i+1).some(later=>covers(later,row)))
}

export function failureLabel(rows) {
  const errors=rows.filter(r=>r.state==='error')
  if (!errors.length) return ''
  const categories=new Set(errors.map(row=>{
    const k=keyOf(row)
    if (k==='page_highlight') return '未能高亮原文'
    if (k==='goto') return '页面跳转未完成'
    if (k==='page_click') return '未能点击指定控件'
    if (k==='page_move') return '未能移动指针'
    if (k==='page_scroll') return '未能滚动页面'
    if (k==='page_observe') return '未能读取页面'
    if (k==='kb_read_section') return '部分原文未能读取'
    if (k==='kb_search') return '资料搜索未成功'
    return toolName(row)+'未完成'
  }))
  return Array.from(categories).join('，')
}
