<script setup>
import { ref, inject, computed, watch, nextTick } from 'vue'
import { ArrowUp, ArrowUpRight, Paperclip, FileText, FileSearch, Quote, X, Library, ListChecks, GitCompareArrows, BookOpen, ChevronDown } from 'lucide-vue-next'
import { suggestions } from '../documents.js'
import { Modal } from 'ant-design-vue'
import { anchor } from '../locate.js'
import { quoteKey } from '../workspace.js'
import { answerParts } from '../references.js'
import { citationLabel, readableText } from '../sourceText.js'
import AgentAnswer from './AgentAnswer.vue'
import UploadRun from './UploadRun.vue'
import RunActivity from './RunActivity.vue'
import UpdateNote from './UpdateNote.vue'
import { updatesOf } from '../progress.js'
const kb = inject('kb')
const { session, state, excerpt, showSource, resolveHere } = kb
const input = ref(null)
const quoteList = ref(null)
const thread = ref(null)
const upload = ref(null)
const readingFile = ref(false)
const icons = [FileSearch, ListChecks, GitCompareArrows]
const clips = refs => refs.map(ref=>({ref,...resolveHere(ref)})).filter(clip=>clip.doc)
const drafts = computed(()=>clips(session.value.quotes))
const sessions = computed(() => session.value.messages.map(m => ({
  ...m, original:m, clips:clips(m.quotes || []),
  sources: m.refs.map(r => ({ ref: r, ...resolveHere(r) })).filter(row => row.doc)
})))
const collapseDown = ref(false)
const hasThread = computed(() => !!sessions.value.length)
const hasSources = computed(()=>sessions.value.at(-1)?.answer && answerParts(sessions.value.at(-1).answer).some(p=>p.link))
const suggestible = computed(()=> !hasThread.value && !session.value.file && !session.value.attachment && !session.value.target &&
  !session.value.quotes.length && !state.offline && state.agent?.library!=='baseline')
const showPrompts = computed(()=>suggestible.value && !session.value.input && !state.connecting)
const interruptedLookup = computed(()=>{
  const log=sessions.value.at(-1)?.activity
  return log?.state==='done' && log.items.some(item=>item.type==='tool' && item.name.includes('alear030_kb_') &&
    ['turn_time_exhausted','tool_budget_exhausted'].includes(item.error?.error))
})
const continuation = computed(() => {
  const doc = excerpt.value?.doc
  if (!doc) return ''
  if (drafts.value.length>1) return '这些原文有什么区别？'
  if (doc.id === 'attendance') return '这条在甲院也适用吗？'
  if (doc.scope === '甲院') return '和标准版有什么区别？'
  return '帮我定位与这段话相关的规定'
})

function active(target) {
  const item = session.value.target
  return item && target.doc === item.doc && item.sid === target.sid && item.version === target.version
}
function focus() { input.value?.focus({preventScroll:true}) }
defineExpose({ focus })
function syncHeight(){
  const area = input.value
  if (!area) return
  area.style.height = 'auto'
  area.style.height = Math.min(132,area.scrollHeight) + 'px'
}
function toEnd() {
  if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
  collapseDown.value = false
}
function onScroll(e) {
  const el = e.target
  collapseDown.value = el.scrollHeight - el.scrollTop - el.clientHeight > 100
}
watch([() => session.value.id, () => sessions.value.length], () => nextTick(toEnd), {immediate:true})
watch([() => sessions.value.at(-1)?.answer, () => sessions.value.at(-1)?.activity?.items.length], () => {
  if (!collapseDown.value && !thread.value?.querySelector('.turn:last-child .run-body,.turn:last-child .metrics')) nextTick(toEnd)
})
watch(() => sessions.value.at(-1)?.upload?.steps.map(s=>s.state).join(), () => nextTick(toEnd))
watch(() => session.value.input, () => nextTick(syncHeight))
watch(()=>session.value.quotes.length,(count,last)=>{
  if(count>last) nextTick(()=>{if (quoteList.value) quoteList.value.scrollTop=quoteList.value.scrollHeight})
})
function submit(text) {
  if (text!==undefined && !showPrompts.value) return
  if (kb.send(text)) nextTick(() => {focus();toEnd()})
}
function retry(item,text=item.question) {
  if (kb.send(text,item.original)) {
    item.original.editing=false
    nextTick(()=>{focus();toEnd()})
  }
}
function edit(item) {
  const current=session.value
  if (current.quotes.length || current.input) {
    item.original.editText=item.question
    item.original.editing=true
    nextTick(()=>thread.value?.querySelector('.retry-edit textarea')?.focus())
  } else {
    current.input=item.question
    current.quotes=[...item.quotes]
    nextTick(focus)
  }
}
function removeQuote(i) {
  session.value.quotes.splice(i,1)
  focus()
}
function keydown(e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    submit()
  }
}
function toLibrary() {
  if (kb.prototype.value) { kb.send('把这份资料上传到知识库。'); return }
  const file=session.value.file
  kb.attachFile(file,found=>new Promise(done=>Modal.confirm({title:'文件里疑似有'+found.join('、'),
    content:'继续后，正文会发送给助手和查重使用的外部模型。',okText:'继续',cancelText:'取消',okType:'danger',
    onOk:()=>done(true),onCancel:()=>done(false)}))).then(()=>nextTick(focus))
}
async function openFile(e) {
  const file=e.target.files[0]
  e.target.value = ''
  if (!file) return
  if (!/\.(md|txt|markdown)$/i.test(file.name)) {state.error='请选择 Markdown 或 TXT 文件。';return}
  if (file.size > 2*1024*1024) {state.error='本地预览支持 2 MB 以内的文本文件。';return}
  readingFile.value=true
  try { kb.importText(file.name, await file.text()) }
  catch(error){ state.error=error.message || '读取失败，请确认文件仍然可用。' }
  finally { readingFile.value=false }
}
</script>

<template>
  <div class="chat-body" :class="{welcome:!hasThread, attached: !!session.target}">
    <div v-if="hasThread" class="thread" ref="thread" @scroll="onScroll" aria-label="会话消息">
      <div class="message-list" role="log" aria-live="polite">
        <article v-for="(item,i) in sessions" :key="session.id + '-' + i" class="turn">
          <div class="bubble">
            <button v-for="clip in item.clips" :key="quoteKey(clip.ref)" class="clip-link" @click="showSource(clip.ref)">
              <b><Quote/>{{ clip.doc.title }} · {{ citationLabel(clip.doc,clip.section) }}</b>
              <span class="two-lines">{{ readableText(clip.section.text,clip.ref.start,clip.ref.end) }}</span>
            </button>
            <div v-if="item.upload || item.attached" class="attach"><FileText/>{{ item.attached || item.upload.file.name }}</div>
            <p>{{ item.question }}</p>
          </div>
          <div class="response">
            <div v-if="!item.agent" class="byline"><span class="mini-mark"><BookOpen /></span>知识库助手<span v-if="!item.upload" class="quiet">本地摘录</span><span v-else class="new-tag">新增</span></div>
            <UploadRun v-if="item.upload" :upload="item.original.upload"/>
            <template v-else-if="item.agent">
              <RunActivity :log="item.activity" :info="state.agent" :answer="item.answer"/>
              <AgentAnswer v-if="item.answer" :text="item.answer"/>
              <template v-if="item.activity.state!=='active'"><UpdateNote v-for="doc in updatesOf(item.activity)" :key="doc.source_version" :doc="doc"/></template>
              <button v-if="i===sessions.length-1 && interruptedLookup && !session.input && !drafts.length"
                type="button" class="follow resume" title="把续查问题带入输入框，确认后发送"
                @click="session.input='请继续核对上轮未查完的内容，补充可点击的原文出处。';focus()">
                <ArrowUpRight/>继续核对
              </button>
              <div v-if="['cancelled','error'].includes(item.activity.state)" class="recovery">
                <span role="status" :class="{warn:item.activity.state==='error'}">{{item.activity.error || '已停止'}}</span>
                <template v-if="!session.pending && !item.editing">
                  <button class="light" @click="retry(item)">重新发送</button>
                  <button class="light" @click="edit(item)">编辑问题</button>
                </template>
                <form v-if="item.editing" class="retry-edit" @submit.prevent="retry(item,item.original.editText)">
                  <textarea aria-label="修改问题" v-model="item.original.editText"/>
                  <button class="light" type="button" @click="item.original.editing=false">取消</button>
                  <button class="primary" :disabled="session.pending || !item.original.editText.trim()">发送修改</button>
                </form>
              </div>
            </template>
            <template v-else-if="item.sources.length">
              <p v-for="(row,n) in item.sources" :key="row.ref.sid" class="evidence">
                <strong v-if="item.sources.length>1">{{ row.doc.scope === '本机会话' || item.sources.every(s=>s.doc.id===row.doc.id) ? row.section.title : row.doc.scope }}</strong>
                {{ row.text }}<button class="cite-index" :aria-label="'查看出处 '+(n+1)" @click="showSource(row.ref)">{{ n+1 }}</button>
              </p>
              <p v-if="item.missing.length" class="missing-scope">未找到{{ item.missing.join('、') }}的对应依据，暂时无法确认差异。</p>
              <div class="sources">
                <div class="quiet">原文出处 · {{ item.sources.length }} 处</div>
                <button v-for="(row,n) in item.sources" :key="row.ref.sid" class="source-card" :class="{chosen:active(row.ref)}"
                  @click="showSource(row.ref)" :aria-label="'打开'+row.doc.title+' · '+row.section.title">
                  <span class="index">{{ n+1 }}</span>
                  <span><b>{{ row.doc.title }}</b><small>{{ row.doc.scope }} · {{ citationLabel(row.doc,row.section) }} {{ row.section.title }}<template v-if="['已被取代','已撤回'].includes(row.doc.status)"> · {{ row.doc.status }}</template></small></span>
                  <ArrowUpRight />
                </button>
              </div>
            </template>
            <p v-else>在{{ session.file ? '这份临时资料' : '当前示例库' }}中没有找到{{ item.missing.length ? '能确认' + item.missing.join('、') + '适用规则' : '匹配问题' }}的原文。可以换成文档里的关键词，或打开资料引用一段再问。</p>
          </div>
        </article>
      </div>
    </div>
    <div class="compose-block">
      <div v-if="!hasThread" class="welcome-heading">
        <div class="home-icon"><BookOpen /></div>
        <h1>{{ drafts.length ? (drafts.length===1?'针对引用提问':'对照原文提问') : session.file ? '想查找哪段内容？' : session.target ? '从这篇资料开始' : '想找哪份资料？' }}</h1>
      </div>
      <button v-if="hasThread && collapseDown" class="to-end icon" aria-label="回到最新消息" @click="toEnd"><ChevronDown/></button>
      <button v-if="continuation && !session.input && !session.pending" class="follow" @click="session.input=continuation;focus()">
        <ArrowUpRight/>{{ continuation }}
      </button>
      <button v-if="session.file && kb.canUpload.value && !session.input && !session.pending" class="follow" @click="toLibrary">
        <ArrowUpRight/>上传到知识库<span v-if="kb.prototype.value" class="new-tag">新增</span>
      </button>
      <form class="composer" @submit.prevent="submit()">
        <div v-if="drafts.length" ref="quoteList" class="quotes" :class="{multiple:drafts.length>1}">
          <div v-for="(clip,i) in drafts" :key="quoteKey(clip.ref)" class="quote-box">
            <button type="button" class="clip-link" @click="showSource(clip.ref)">
              <b><Quote/><span class="ellipsis">{{ clip.doc.title }}</span><span>{{ citationLabel(clip.doc,clip.section) }}</span></b>
              <span class="two-lines">{{ readableText(clip.section.text,clip.ref.start,clip.ref.end) }}</span>
            </button>
            <button type="button" class="icon" :aria-label="drafts.length===1?'移除引用':'移除引用 '+(i+1)" @click="removeQuote(i)"><X /></button>
          </div>
        </div>
        <div v-if="session.attachment && !hasThread" class="attach"><FileText/><span class="ellipsis">{{ session.attachment.name }}</span><button type="button" class="icon" aria-label="移除附件" @click="session.attachment=null"><X/></button></div>
        <textarea v-model="session.input" ref="input" aria-label="向知识库提问" rows="1"
          :placeholder="drafts.length>1 ? '对照这些原文提问…' : excerpt ? '针对这段原文继续问…' : hasThread ? '继续提问…' : '描述你想找的内容，或直接提问…'" @keydown="keydown" />
        <div class="input-tools">
          <button type="button" class="icon" :disabled="readingFile" aria-label="打开本地文档" title="在新会话读取 Markdown 或 TXT，2 MB 以内" @click="upload.click()"><Paperclip /></button>
          <input ref="upload" type="file" accept=".md,.markdown,.txt" hidden @change="openFile" />
          <button type="button" v-if="session.file" class="scope" @click="showSource(anchor(session.file,session.file.sections[0]))"><FileText/><span class="ellipsis">{{session.file.title}}</span></button>
          <button type="button" v-else class="scope" @click="kb.search.value='';state.showLibrary=true"><Library/>{{state.agent?.library==='baseline'?'资料库':'示例资料库'}}</button>
          <button v-if="session.pending && state.agent" type="button" class="send stop-agent" aria-label="停止操作" @click="kb.stop"><span/></button>
          <button v-else class="send" type="submit" aria-label="发送" :disabled="!session.input.trim() || state.connecting || session.pending"><ArrowUp/></button>
        </div>
      </form>
      <div v-if="session.problem" class="warn" role="alert">{{ session.problem }}</div>
      <div v-if="suggestible" class="prompts" :inert="!showPrompts" :class="{reserved:!showPrompts}">
        <div class="quiet">试试这些问题</div>
        <button v-for="(q,i) in suggestions" :key="q" :disabled="!showPrompts" @click="submit(q)">
          <component :is="icons[i]"/><span>{{ q }}</span><ArrowUpRight/>
        </button>
      </div>
      <div v-else-if="session.file || hasSources || (!state.agent && !state.connecting && !state.offline && hasThread)" class="footnote">{{ session.file ? '仅检索这份本地文件，尚未入库' : state.agent ? '点击回答中的出处可核对原文' : '按关键词摘录示例原文，请核对适用范围' }}</div>
    </div>
  </div>
</template>
