<script setup>
import { computed, ref, watch, inject, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { Modal } from 'ant-design-vue'
import { Undo2, X, Maximize2, Minimize2, ArrowLeft, TextQuote, LocateFixed, BookOpen, List, ChevronDown, Quote, FileUp } from 'lucide-vue-next'
import { ME } from '../intake.js'
import { edition } from '../uploads.js'
import { anchor } from '../locate.js'
import SourceText from './SourceText.vue'

const props=defineProps({ active:Boolean, mobile:Boolean })
const emit=defineEmits(['compose'])
const kb=inject('kb')
const { session, location: hit, state }=kb
const doc=computed(()=>hit.value.doc)
const remote=computed(()=>!!doc.value.source_version)
const versions=computed(()=>remote.value ? doc.value.versions || [] : [...state.docs,...state.old].filter(d=>d.id===doc.value.id))
const latest=computed(()=>remote.value ? doc.value.versions?.[0] : state.docs.find(d=>d.id===doc.value.id))
const replaced=computed(()=>['已被取代','已撤回'].includes(doc.value.status))
const prior=computed(()=>remote.value ? doc.value.undo : mine.value && state.old.find(d=>d.id===doc.value.id && d.version===doc.value.replaces))
function undo(){
  const target=doc.value
  Modal.confirm({title:'撤回这次更新？',okText:'撤回',cancelText:'取消',
    content:`《${target.title}》恢复为 ${edition(prior.value) || '原版'}。${edition(target)}不再被检索到，引用过它的回答仍能打开原文。`,
    async onOk(){
      try { const now=await kb.undoUpdate(target); if (doc.value.id===target.id) await kb.showDocument(now) }
      catch(e) { state.error=e.message }
    }})
}
const same=v=>remote.value ? v.source_version===doc.value.source_version : v===doc.value
const mine=computed(()=>remote.value ? doc.value.can_update : latest.value===doc.value && doc.value.owner===ME)
const open=d=>remote.value ? kb.openLink({doc:doc.value.id,source_version:d.source_version}) : kb.showSource(anchor(d,d.sections.find(s=>s.title===current.value.title) || d.sections[0]))
const marker=computed(()=>session.value.target)
const current=computed(()=>hit.value.section)
const selected=ref(null)
const article=ref(null)
const showIndex=ref(false)
const showTitle=ref(false)
const alert=ref('')
const formatNumber=n=>String(n).padStart(2, '0')
function jump(section) {
  const focus=session.value.focus
  kb.showSource(anchor(doc.value,section))
  session.value.focus=focus
  showIndex.value=false
}
function center(){
  if (!props.active) return
  const parent=article.value, target=parent?.querySelector('mark')
  if (!target) return
  if (current.value===doc.value.sections[0] && hit.value.text===current.value.text) {
    parent.scrollTop=0
    return
  }
  const targetBox=target.getBoundingClientRect()
  const dist=targetBox.top-parent.getBoundingClientRect().top
  const offset = dist + parent.scrollTop
  parent.scrollTop = offset + targetBox.height < parent.clientHeight * .77 ? 0
    : offset - Math.max(65,Math.min(parent.clientHeight*.34, (parent.clientHeight-targetBox.height)*.45))
}
function resetView(){
  selected.value=null
  alert.value=''
  showIndex.value=false
  nextTick(()=>{center();scrollHeader()})
}
function scrollHeader(){
  const h=article.value?.querySelector('h1')
  showTitle.value=!!h && h.getBoundingClientRect().bottom<article.value.getBoundingClientRect().top
}
watch([()=>state.serial,()=>props.active,()=>session.value.focus],resetView,{immediate:true,flush:'post'})
function selectionChanged(){
  if (!props.active) return
  const sel=window.getSelection()
  if (!sel?.rangeCount || sel.isCollapsed) {selected.value=null;return}
  const range=sel.getRangeAt(0)
  const block=range.startContainer.parentElement?.closest('[data-paragraph]')
  if (!block || !article.value?.contains(block)) {selected.value=null;return}
  if(!block.contains(range.endContainer)){
    alert.value='请在同一节中选择文字。'
    selected.value=null
    return
  }
  const section=doc.value.sections.find(x=>x.sid===block.dataset.paragraph)
  const raw=range.toString(), text=raw.trim()
  if (!text || !section){selected.value=null;return}
  const before=range.cloneRange()
  before.selectNodeContents(block)
  before.setEnd(range.startContainer,range.startOffset)
  const start=before.toString().length+raw.length-raw.trimStart().length
  if (section.text.slice(start,start+text.length)!==text) { selected.value=null;return }
  alert.value=''
  selected.value=anchor(doc.value,section,start,start+text.length)
}
function cite(a){
  if (!a || !kb.cite(a)) return
  window.getSelection()?.removeAllRanges()
  selected.value=null
  emit('compose')
}
function close(){
  if(props.mobile || session.value.focus){
    session.value.focus=false
    session.value.reading=false
  }else kb.closeSource()
  emit('compose')
}
function closeMenu(e){if(!e.target.closest('.chapter-picker'))showIndex.value=false}
onMounted(()=>{
  document.addEventListener('selectionchange',selectionChanged)
  document.addEventListener('pointerdown',closeMenu)
  window.addEventListener('resize',center)
})
onBeforeUnmount(()=>{
  document.removeEventListener('selectionchange',selectionChanged)
  document.removeEventListener('pointerdown',closeMenu)
  window.removeEventListener('resize',center)
})
</script>

<template>
  <div class="reader" aria-label="文档阅读区">
    <div class="bar doc-bar">
      <button v-if="mobile" class="light" @click="close"><ArrowLeft />对话</button>
      <div v-if="!mobile || showTitle" class="bar-title reader-name"><BookOpen v-if="!mobile"/><span class="ellipsis" :title="doc.title">{{showTitle?doc.title:'文档原文'}}</span></div>
      <div class="bar-tools">
        <button v-if="kb.canUpload.value && mine" class="light" @click="kb.openUpload(doc)"><FileUp/>上传新版<span v-if="kb.prototype.value" class="new-tag">新增</span></button>
        <button v-if="!mobile" class="light" @click="session.focus=!session.focus">
          <Minimize2 v-if="session.focus"/><Maximize2 v-else/>{{ session.focus ? '返回对话' : '专注' }}
        </button>
        <button v-if="!mobile && !session.focus" class="icon" aria-label="关闭文档" @click="close"><X/></button>
      </div>
    </div>
    <div class="doc-scroll" ref="article" @scroll.passive="scrollHeader">
      <article class="paper">
        <div v-if="replaced && latest" class="superseded"><span>此版本{{doc.status}}，现行版本为 {{edition(latest) || '新版'}}<span v-if="kb.prototype.value" class="new-tag">新增</span></span><button class="light" @click="open(latest)">查看现行版</button></div>
        <header>
          <div class="kicker">{{doc.scope}}<span v-if="doc.version">· v{{doc.version}}</span> <span class="status">{{doc.local?'仅本次会话':doc.status || '现行'}}</span>
          </div>
          <h1>{{ doc.title }}</h1>
          <div v-if="doc.owner" class="doc-meta"><span>{{doc.owner}} {{doc.department}} · {{doc.updated}}</span><span v-if="doc.note">{{doc.note}}</span>
            <span v-if="versions.length>1" class="versions"><button v-for="v in versions" :key="v.source_version || v.version" :class="{picked:same(v)}" @click="open(v)">{{edition(v) || '原版'}}<template v-if="v.status==='已撤回'">（已撤回）</template></button></span>
            <button v-if="prior" type="button" class="light undo" @click="undo"><Undo2/>撤回更新<span v-if="kb.prototype.value" class="new-tag">新增</span></button></div>
          <details v-if="doc.card" class="doc-card"><summary>资料卡 · {{doc.card.class}} · {{doc.card.types.join('、')}}</summary><p>{{doc.card.summary}}</p><ul><li v-for="p in doc.card.points" :key="p">{{p}}</li></ul></details>
        </header>
        <section v-for="part in doc.sections" :key="part.sid" :class="{located:current.sid===part.sid,whole:current.sid===part.sid && hit.text===part.text && part.text.includes('\n')}">
          <h2><span>{{formatNumber(part.number)}}</span>{{part.title}}</h2>
          <SourceText :sid="part.sid" :text="part.text" :marker="part.sid===current.sid?marker:undefined"/>
          <div v-if="part.sid===current.sid" class="quote-actions">
            <button class="quote-btn" :disabled="kb.isCited(marker)" @click="cite(marker)" @mousedown.prevent>
              <Quote/>{{kb.isCited(marker)?'已引用':hit.text===part.text?'引用本段':'引用高亮内容'}}
            </button>
          </div>
        </section>
      </article>
    </div>
    <footer class="reader-footer">
      <div v-if="selected" class="selection-tools" @mousedown.prevent>
        <span>已选 {{selected.end-selected.start}} 字</span>
        <button class="primary" :disabled="kb.isCited(selected)" @pointerdown.prevent @click="cite(selected)"><TextQuote/>{{kb.isCited(selected)?'已引用':'引用选中'}}</button>
      </div>
      <template v-else>
        <div class="chapter-picker" @keydown.esc.stop="showIndex=false">
          <button class="light" aria-label="章节目录" :aria-expanded="showIndex" @click="showIndex=!showIndex">
            <List/>章节 {{current.number}} / {{doc.sections.length}}<ChevronDown/>
          </button>
          <div class="chapters" v-if="showIndex">
            <button v-for="part in doc.sections" :key="part.sid" :class="{picked:part.sid===current.sid}" @click="jump(part)">
              <span>{{formatNumber(part.number)}}</span>{{part.title}}
            </button>
          </div>
        </div>
        <div v-if="alert" class="warn" role="status">{{alert}}</div>
        <button v-else class="light" @click="center"><LocateFixed/>回到高亮</button>
      </template>
    </footer>
  </div>
</template>
