<script>
const inspected=new WeakMap()
</script>

<script setup>
import {computed,reactive,ref,watch,onBeforeUnmount} from 'vue'
import {BookOpen,ChevronRight,FileText,MousePointer2,SlidersHorizontal,Ellipsis,Copy,CircleAlert,LoaderCircle,BookOpenCheck} from 'lucide-vue-next'
import {callsOf,modelsOf,duration,usageOf} from '../activity.js'
import {timelineOf,currentLabel,resultLabel,failureLabel,unresolved} from '../progress.js'
import CallRecord from './CallRecord.vue'
import AgentAnswer from './AgentAnswer.vue'

const props=defineProps({log:{type:Object,required:true},info:Object,answer:String})
const panel=inspected.get(props.log) || reactive({debug:false,open:null,details:new Set()})
inspected.set(props.log,panel)
const menu=ref(null)
const copyStatus=ref('')
let timer
const live=computed(()=>props.log.state==='active')
const calls=computed(()=>callsOf(props.log))
const parts=computed(()=>timelineOf(props.log))
const groups=computed(()=>parts.value.flatMap(part=>part.groups || []))
// 出了最终回答就折叠；中途停止或出错时，助手说过的话继续留着
const open=computed(()=>panel.open ?? (props.log.state!=='done' && parts.value.some(part=>part.type==='note')))
const partLabel=rows=>rows.some(row=>row.state==='success') ? resultLabel(rows) : failureLabel(rows) || resultLabel(rows)
// When another section arrives, keep the first expanded receipt in view.
watch(groups,(next,previous)=>{
  for (const group of next) {
    if (group.rows.length>1 && previous.some(g=>g.rows.length===1 &&
        panel.details.has(g.rows[0].id) && group.rows.includes(g.rows[0]))) {
      panel.details.add(group.id)
    }
  }
})
const models=computed(()=>modelsOf(props.log))
const failure=computed(()=>{
  const errors=unresolved(calls.value)
  if (!errors.length) return ''
  const late=errors.some(row=>row.error?.error==='turn_time_exhausted')
  return (late?'本轮超时，':'')+failureLabel(errors)
})
const heading=computed(()=>{
  if (live.value) return currentLabel(props.log)
  if (!calls.value.length) return ''
  if (failure.value) return failure.value
  return resultLabel(calls.value)
})
const metrics=computed(()=>{
  const u=usageOf(props.log),info=props.info,profile=info?.profile
  const empty=live.value && !u.finished?'等待回执':'未返回'
  const count=v=>Number.isFinite(v)?v.toLocaleString('zh-CN'):empty
  const charge=v=>v==null?empty:v.toLocaleString('zh-CN',{maximumFractionDigits:10})+' '+(u.unit || '（币种未标明）')
  const signals=models.value.map(x=>x.thinkingMs).filter(Number.isFinite)
  return [
    ['回答模型',props.log.model || '未返回'],['调用渠道',info?.provider || '未提供'],
    ['思考模式',({enabled:'已开启',disabled:'已关闭'})[props.log.thinking] || '未报告'],
    ['请求的推理强度',info?.effort || '未指定'],
    [profile?.source || '当前用户',[profile?.display,profile?.department].filter(Boolean).join(' · ') || '未提供'],
    ['本轮总耗时',duration(props.log.elapsed)],['首段公开文字',duration(props.log.firstText)],
    ...(signals.length?[['思考信号累计时长',duration(signals.reduce((a,b)=>a+b,0))]]:[]),
    ['模型请求',u.requests+' 次'],['工具调用',calls.value.length+' 次'],
    ['工具失败',calls.value.filter(c=>c.state==='error').length+' 次'],
    ['输入 Token',count(u.input)],['输出 Token',count(u.output)],
    ['总 Token',count(u.total)],['其中推理 Token',count(u.reasoning)],
    ['模型接口费用',charge(u.cost)],
    ...(u.listCost==null?[]:[['接口参考标价',charge(u.listCost)]])
  ]
})
function toggle(id) {
  if (panel.details.has(id)) panel.details.delete(id)
  else panel.details.add(id)
}
function debug() {
  panel.debug=!panel.debug
  if (menu.value) menu.value.open=false
}
async function copyAnswer(){
  try { await navigator.clipboard.writeText(props.answer); copyStatus.value='已复制' }
  catch { copyStatus.value='请长按复制' }
  clearTimeout(timer)
  timer=setTimeout(()=>{copyStatus.value='';if(menu.value) menu.value.open=false},1400)
}
onBeforeUnmount(()=>clearTimeout(timer))
</script>

<template>
  <section class="activity" aria-label="本轮执行过程">
    <div class="byline">
      <span class="mini-mark"><BookOpen/></span>知识库助手
      <button class="debug" type="button" aria-label="调试" :aria-expanded="panel.debug" @click="debug">
        <SlidersHorizontal/>调试
      </button>
      <details class="more" ref="menu" @keydown.esc.stop="menu.open=false" @focusout="e=>{if(!menu.contains(e.relatedTarget)) menu.open=false}">
        <summary aria-label="更多操作"><Ellipsis/></summary>
        <div class="more-menu">
          <button type="button" @click="debug"><SlidersHorizontal/>{{panel.debug?'收起调试':'调试信息'}}</button>
          <button v-if="answer" type="button" @click="copyAnswer"><Copy/>{{copyStatus||'复制回答'}}</button>
        </div>
      </details>
    </div>
    <div v-if="panel.debug" class="metrics">
      <dl>
        <div v-for="[label,value] in metrics" :key="label"><dt>{{label}}</dt><dd>{{value}}</dd></div>
      </dl>
      <small>用量和费用只统计回答模型。思考信号时长按接口实际返回的区间计算。</small>
    </div>
    <button v-if="!live && parts.length" type="button" class="summary record" :class="{failed:failure}" :aria-expanded="open" @click="panel.open=!open">
      <CircleAlert v-if="failure"/>
      <BookOpenCheck v-else/>
      <span>{{heading || '查看过程'}}</span>
      <ChevronRight class="chev"/>
    </button>
    <div v-if="live || open" :class="live?'timeline':'run-body'">
      <template v-for="(part,n) in parts" :key="part.id">
        <AgentAnswer v-if="part.type==='note'" class="note" :text="part.text"/>
        <template v-else>
          <button v-if="live" type="button" class="summary" :aria-expanded="panel.details.has(part.id)" @click="toggle(part.id)">
            <LoaderCircle v-if="n===parts.length-1 && heading" class="rotating"/>
            <BookOpenCheck v-else/>
            <span>{{n===parts.length-1 && heading || partLabel(part.rows)}}</span>
            <ChevronRight class="chev"/>
          </button>
          <div v-if="!live || panel.details.has(part.id)" :class="{'run-body':live}">
            <template v-for="group in part.groups" :key="group.id">
              <button v-if="group.rows.length>1" class="group" type="button" :aria-expanded="panel.details.has(group.id)" @click="toggle(group.id)">
                <component :is="group.type==='page'?MousePointer2:FileText"/>
                <span>{{group.label}}</span>
                <small :class="{failed:group.fail}">{{group.fail?group.fail+' 次失败':group.pending?'进行中':group.hint}}</small>
                <ChevronRight class="chev"/>
              </button>
              <div v-if="group.rows.length===1 || panel.details.has(group.id)" :class="{children:group.rows.length>1}">
                <CallRecord v-for="row in group.rows" :row="row" :key="row.id" :ordinal="calls.indexOf(row)+1" :debug="panel.debug" :grouped="group.rows.length>1"
                  :opened="panel.details.has(row.id)" @toggle="toggle(row.id)"/>
              </div>
            </template>
          </div>
        </template>
      </template>
      <div v-if="live && heading && parts.at(-1)?.type!=='tools'" class="status-line" role="status">
        <span class="pulse" aria-hidden="true"><i/><i/><i/></span>{{heading}}
      </div>
    </div>
  </section>
</template>

<style scoped>
.activity{container-type:inline-size;min-width:0;color:#676872;font-size:13px;line-height:1.6}
.byline{color:var(--ink)}
.summary,.group,.debug,.status-line,.more summary,.more button{display:flex;align-items:center;gap:7px;min-height:28px;text-align:left;border-radius:7px}
.activity :deep(svg.lucide){width:15px;height:15px}
.mini-mark svg.lucide{width:17px;height:17px}
.debug,.more{margin-left:auto;font-size:12px;color:#70717a;font-weight:400}
.debug{padding:2px 6px;opacity:0;transition:opacity .15s}
.response:hover .debug,.response:focus-within .debug,.debug:focus,.debug[aria-expanded=true]{opacity:1}
.debug[aria-expanded=true],.more[open]>summary{color:var(--brand-red)}
.more{position:relative;display:none}
.more summary{list-style:none;justify-content:center;min-width:36px}
.more summary::-webkit-details-marker{display:none}
.more summary svg.lucide{width:19px;height:19px}
.more-menu{position:absolute;right:0;top:100%;z-index:5;padding:4px;width:132px;border-radius:10px;background:white;border:1px solid var(--line);box-shadow:0 4px 18px #10102012}
.more button{padding:8px 12px;width:100%;font-size:13px}
@media(pointer:coarse),(max-width:699px){.debug{display:none}.more{display:block}.more summary{min-height:36px}.more button{min-height:42px}}
@media(hover:none) and (pointer:fine){.debug{opacity:1}}
.record,.status-line{margin-top:6px}
.status-line{gap:10px}
.pulse{display:flex;gap:3px}
.pulse i{width:4px;height:4px;border-radius:50%;background:var(--brand-red);animation:pulse 1.2s ease-in-out infinite}
.pulse i:nth-child(2){animation-delay:.16s}.pulse i:nth-child(3){animation-delay:.32s}
@keyframes pulse{0%,100%{opacity:.35}50%{opacity:1}}
.activity :deep(.rotating){animation:spin .95s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.activity :deep(.rotating),.pulse i{animation:none}}
.summary,.group{max-width:100%;padding:4px;color:inherit}
.summary span,.group span{overflow-wrap:anywhere;min-width:0}
.group{width:100%;min-height:36px;color:var(--ink)}
.group small{margin-left:auto;white-space:nowrap;color:#70717a}
.summary:hover,.group:hover,.debug:hover,.more button:hover{background:var(--soft);color:var(--ink)}
[aria-expanded=true]>.chev{transform:rotate(90deg)}
.failed,.group small.failed{color:#aa3314}
.run-body{margin:5px 0 5px 11px;padding-left:10px;border-left:1px solid var(--line)}
.children{margin-left:16px}
.timeline>*{margin-top:6px}
.timeline>.note{margin:10px 0;font-size:15px;line-height:1.75;color:var(--ink)}
.run-body>.note{margin:8px 4px}
.metrics{border-radius:10px;background:#f7f7f9;margin-top:8px;padding:10px 13px}
.metrics dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr));gap:8px 14px;margin:0 0 8px}
.metrics dt{font-size:11px;color:#686970}
.metrics dd{margin:0;color:var(--ink);font-size:13px;overflow-wrap:anywhere}
summary{cursor:pointer}
@container (max-width:400px){.run-body{margin-left:6px;padding-left:6px}.children{margin-left:6px}}
</style>
