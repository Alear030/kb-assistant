import { nextTick } from 'vue'
import { parseSource, toAnchor, toReference, locatePhrase } from './references.js'
import { readableText } from './sourceText.js'
import tools from './pageTools.json'

const allowed = [
  '.nav-main button:last-child','.composer .scope','.doc-row','.doc-bar button',
  '.chapter-picker button','.reader-footer button.light','.source-card','.clip-link',
  '.answer-source','.cite-index','.chat-pane .bar > button.light','.ant-drawer-close'
].join(',')
const rect = el => el.getBoundingClientRect()
const label = el => el.getAttribute('aria-label') || (el.querySelector('b') || el).innerText.trim().slice(0,100)
const rendered = el => el?.isConnected && !!el.getClientRects().length && !el.disabled
const frame = () => new Promise(resolve=>requestAnimationFrame(()=>resolve()))
function visible(el) {
  if (!rendered(el)) return false
  const b=rect(el)
  const x=b.left+b.width/2, y=b.top+b.height/2
  return x>=0 && x<innerWidth && y>=0 && y<innerHeight && el.contains(document.elementFromPoint(x,y))
}
function rangeFor(block,a) {
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT)
  const range=new Range()
  let node,base=0
  while ((node=walker.nextNode())) {
    const limit=base+node.length
    if (base<=a.start && a.start<limit) range.setStart(node,a.start-base)
    if (base<a.end && a.end<=limit) {
      range.setEnd(node,a.end-base)
      return range
    }
    base=limit
  }
  throw Error('原文在页面中已改变。')
}
function visibleText(block) {
  const area=rect(block.closest('.doc-scroll,.thread'))
  const b=rect(block)
  if (b.bottom<=area.top || b.top>=area.bottom) return ''
  // Bound context to the visible line span, even inside a multi-screen paragraph.
  const range=document.createRange()
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT)
  let text='',node
  while ((node=walker.nextNode()) && text.length<320) {
    if (node.parentElement.matches('.md-syntax,.md-divider,.md-bullet')) continue
    const boundary=(bottom)=>{
      let lo=0,hi=node.length
      while (lo<hi) {
        const mid=(lo+hi)>>1
        range.setStart(node,mid); range.setEnd(node,mid+1)
        const r=range.getBoundingClientRect()
        if (bottom?r.top<area.bottom:r.bottom<=area.top) lo=mid+1
        else hi=mid
      }
      return lo
    }
    text+=node.data.slice(boundary(false),boundary(true))
  }
  return text.slice(0,320)
}

export function createPageTools(kb,openSource) {
  const {state,session}=kb
  let version=0, nodes=new Map(), hovered, timer
  const clear=()=>{
    clearTimeout(timer)
    hovered?.classList.remove('agent-hover')
    hovered=null
    state.pointer=null
  }
  const point=(el,b)=>{
    const x=Math.round(b.left+Math.min(26,b.width/2)),y=Math.round(b.top+b.height/2)
    if (!el.contains(document.elementFromPoint(x,y))) throw Error('目标不在可见范围内。')
    hovered?.classList.remove('agent-hover')
    hovered=el
    el.classList.add('agent-hover')
    el.dispatchEvent(new MouseEvent('mouseover',{bubbles:true,clientX:x,clientY:y}))
    state.pointer={x,y}
    clearTimeout(timer)
    timer=setTimeout(clear,6000)
    return {x,y}
  }
  function observe() {
    const controls=[]
    nodes=new Map()
    version++
    for (const el of document.querySelectorAll(allowed)) {
      if (!visible(el)) continue
      const target=version+'.'+(controls.length+1)
      const name=label(el)
      if (!name) continue
      nodes.set(target,{el,name,serial:state.serial,session:session.value.id,scroll:rect(el).top})
      controls.push({target,name})
    }
    const hit=kb.location.value
    const reader=hit && rendered(document.querySelector('.reader')) && !state.showLibrary
    const page=state.showLibrary?'library':reader?'reader':'chat'
    const result={page,controls}
    if (page!=='library' && rendered(document.querySelector('.thread'))) {
      result.messages=Array.from(document.querySelectorAll('.bubble p,.agent-answer,.evidence')).map(visibleText).filter(Boolean)
    }
    if (reader) {
      const doc=hit.doc
      result.current={doc:doc.id,source_version:doc.source_version,title:doc.title,sid:hit.section.sid}
      const parts=Array.from(document.querySelectorAll('[data-paragraph]')).map(el=>({
        sid:el.dataset.paragraph,text:visibleText(el)
      })).filter(row=>row.text)
      // The visible page must not be a second full-document API.
      if (parts.length===doc.sections.length && parts.every((p,i)=>p.text===readableText(doc.sections[i].text))) {
        const last=parts.at(-1)
        last.text=last.text.slice(0,Math.floor(last.text.length/2))
        result.partial=true
      }
      result.visible=parts
      const selection=window.getSelection()
      if (selection?.rangeCount && !selection.isCollapsed && document.querySelector('.reader').contains(selection.anchorNode))
        result.selection=selection.toString().slice(0,320)
    }
    return result
  }

  async function execute(name,args={},valid=()=>true) {
    const spec=tools.find(t=>t.name===name)
    if (!valid() || !spec || !args || typeof args!=='object' ||
        Object.keys(args).some(k=>!Object.hasOwn(spec.parameters.properties,k))) throw Error('页面工具或参数无效。')
    const hit=kb.location.value
    const doc=hit?.doc
    if (name==='alear030_page_observe') return observe()
    if (name==='alear030_goto') {
      clear()
      if (args.link || args.doc) {
        const a=await openSource(args.link || {doc:args.doc,source_version:args.source_version,sid:args.sid},valid)
        if (!valid()) throw Error('已停止。')
        return {opened:toReference(kb.location.value.doc,a)}
      }
      if (args.page==='library') {
        state.showLibrary=true
        state.showNav=false
      } else if (args.page==='chat') {
        state.showLibrary=false
        kb.closeSource()
      } else if (args.page==='reader' && doc) kb.showSource(session.value.target)
      else throw Error('请提供有效页面或文档定位。')
      await nextTick()
      return {page:args.page}
    }
    if (name==='alear030_page_scroll') {
      const areas={chat:'.thread',reader:'.doc-scroll',library:'.ant-drawer-body'}
      const el=Object.hasOwn(areas,args.area) && document.querySelector(areas[args.area])
      if ((state.showLibrary && args.area!=='library') || !rendered(el) || !Number.isInteger(args.delta)) throw Error('当前没有该滚动区域或方向无效。')
      clear()
      const before=el.scrollTop
      el.scrollTop+=args.delta
      nodes.clear()
      return {area:args.area,delta:el.scrollTop-before,position:el.scrollTop,end:el.scrollTop+el.clientHeight>=el.scrollHeight-1}
    }
    if (name==='alear030_page_highlight' || (name==='alear030_page_move' && !args.target)) {
      if (!doc || !rendered(document.querySelector('.reader')) || state.showLibrary) throw Error('原文未在当前页面显示。')
      const ref=args.link?parseSource(args.link):args.text && args.start===undefined?locatePhrase(doc,args.sid,args.text):{doc:doc.id,source_version:doc.source_version,...args}
      if (!ref.sid || ref.start===undefined || ref.end===undefined) throw Error('请提供原句位置。')
      const a=toAnchor(doc,ref)
      const source=doc.sections.find(p=>p.sid===a.sid).text
      const actual=source.slice(a.start,a.end)
      if (args.text && actual!==args.text && readableText(source,a.start,a.end)!==args.text)
        throw Error('原文与指定区间不一致，未操作。请传原句或重新核对位置。')
      if (name==='alear030_page_highlight') {
        clear()
        kb.showSource(a)
        await nextTick()
        await frame()
        if (!valid()) throw Error('已停止。')
        const mark=document.querySelector('.reader mark')
        if (!mark || mark.textContent!==kb.location.value.text) throw Error('高亮未能完成。')
        return {highlighted:ref,actual:actual.slice(0,120)}
      }
      const el=Array.from(document.querySelectorAll('[data-paragraph]')).find(el=>el.dataset.paragraph===a.sid)
      if (!el) throw Error('原文不在当前页面。')
      const b=Array.from(rangeFor(el,a).getClientRects()).find(box=>box.width && box.height)
      if (!b) throw Error('未找到可指向的文字。')
      return {moved:point(el,b),actual:actual.slice(0,120),clicked:false}
    }
    const entry=nodes.get(args.target)
    if (!entry || entry.session!==session.value.id || entry.serial!==state.serial || !visible(entry.el) ||
        label(entry.el)!==entry.name || Math.abs(rect(entry.el).top-entry.scroll)>1 || !entry.el.matches(allowed))
      throw Error('控件已变化或不可见，请重新观察。')
    const position=point(entry.el,rect(entry.el))
    if (name==='alear030_page_move') return {moved:position,clicked:false}
    if (name!=='alear030_page_click') throw Error('未知操作。')
    await frame()
    if (!valid() || !visible(entry.el) || entry.serial!==state.serial || label(entry.el)!==entry.name)
      throw Error('页面已变化，未点击。')
    nodes.clear()
    if (entry.el.matches('.answer-source')) await openSource(entry.el.title,valid)
    else if (entry.el.matches('.doc-row') && entry.el.dataset.version) {
      await openSource({doc:entry.el.dataset.doc,source_version:entry.el.dataset.version},valid)
    } else entry.el.click()
    await nextTick()
    return {clicked:entry.name,page:state.showLibrary?'library':rendered(document.querySelector('.reader'))?'reader':'chat'}
  }
  return {execute,clear}
}
