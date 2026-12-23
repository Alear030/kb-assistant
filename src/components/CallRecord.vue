<script setup>
import {computed} from 'vue'
import {ChevronRight,Check,CircleAlert,LoaderCircle,Square} from 'lucide-vue-next'
import {toolName,toolHint,duration} from '../activity.js'
import ToolPayload from './ToolPayload.vue'

const props=defineProps({row:Object,opened:Boolean,debug:Boolean,ordinal:Number,grouped:Boolean})
defineEmits(['toggle'])
const labels={waiting:'等待中',processing:'进行中',success:'已完成',error:'失败',cancelled:'已停止',incomplete:'未完成'}
const hint=computed(()=>{
  const row=props.row
  if (row.error?.error==='turn_time_exhausted') return '超出本轮时限，未执行'
  if (row.error?.error==='tool_budget_exhausted') return '已达本轮调用上限，未执行'
  if (row.state==='error') return toolHint(row)
  return (props.grouped && row.output?.title) || toolHint(row)
})
</script>

<template>
  <div class="call-record" :class="{failed:row.state==='error'}">
    <button type="button" class="call" :aria-expanded="opened" @click="$emit('toggle')">
      <LoaderCircle v-if="['processing','waiting'].includes(row.state)" class="rotating"/>
      <CircleAlert v-else-if="row.state==='error'" />
      <Check v-else-if="row.state==='success'" />
      <Square v-else/>
      <span class="call-title"><span>{{toolName(row)}}</span><small v-if="hint">{{hint}}</small></span>
      <span class="state">{{row.state==='success' && row.ms!=null?duration(row.ms):labels[row.state]}}</span>
      <ChevronRight class="chev"/>
    </button>
    <div v-if="opened" class="io">
      <code>第 {{ordinal}} 次 · {{row.name}}</code>
      <small v-if="debug">调用 ID　{{row.id}}</small>
      <ToolPayload v-if="row.input!==undefined" :label="row.state==='waiting'?'待执行参数':'实际输入'" :value="row.input"/>
      <details v-if="row.proposed!=null">
        <summary>搜索原问已校正，查看模型提交的参数</summary>
        <ToolPayload label="模型提交" :value="row.proposed"/>
      </details>
      <p v-if="row.truncated">仅模型收到的内容被截断，下面保留完整回执。</p>
      <ToolPayload v-if="row.output!=null" label="工具输出" :value="row.output"/>
      <ToolPayload v-if="row.error" label="错误信息" :value="row.error"/>
      <small v-if="row.output==null && !row.error">{{['waiting','processing'].includes(row.state)?'等待工具返回…':'未收到工具输出'}}</small>
    </div>
  </div>
</template>

<style scoped>
.call{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:7px;text-align:left;width:100%;border-radius:7px;padding:7px 5px;line-height:1.55}
.call:hover,.call[aria-expanded=true]{background:var(--soft)}
.call-title{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 9px;color:var(--ink);min-width:0;overflow-wrap:anywhere}
.call-title small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
small,.state{color:#70717a;font-size:12px}
.state{white-space:nowrap;font-variant-numeric:tabular-nums}
.failed .call,.failed .call-title,.failed small,.failed .state{color:#aa3314}
.call[aria-expanded=true] .chev{transform:rotate(90deg)}
.io{padding:6px 2px 12px;min-width:0;overflow-wrap:anywhere}
.io code,.io small{display:block;font-size:12px;line-height:1.8}
.io p,details{margin-top:7px;font-size:12px}
summary{cursor:pointer}
@container (max-width:440px){.call-title{display:block}.call-title small{display:block}}
</style>
