<script setup>
import { h, inject } from 'vue'
import { answerParts } from '../references.js'
import { answerBlocks } from '../answerBlocks.js'

defineProps({text:{type:String,required:true}})
const kb=inject('kb')
const Inline = ({text})=>answerParts(text).map(p=>p.link
  ? h('button',{class:'answer-source',type:'button',title:p.link,onClick:()=>kb.openLink(p.link)},p.text)
  : p.tag ? h(p.tag,p.text) : p.text)
</script>

<template>
  <div class="agent-answer">
    <template v-for="(block,i) in answerBlocks(text)" :key="i">
      <div v-if="block.tag==='table'" class="answer-table" tabindex="0">
        <table>
          <thead><tr><th v-for="(v,k) in block.header" :key="k" scope="col"><Inline :text="v"/></th></tr></thead>
          <tbody>
            <tr v-for="(row,j) in block.rows" :key="j">
              <td v-for="(v,k) in row" :key="k"><Inline :text="v"/></td>
            </tr>
          </tbody>
        </table>
      </div>
      <hr v-else-if="block.tag==='hr'"/>
      <component v-else :is="block.tag"><Inline :text="block.text"/></component>
    </template>
  </div>
</template>

<style scoped>
.agent-answer>*+*{margin-top:10px}
h3{font-size:15px;line-height:1.6;margin-bottom:4px}
hr{border:0;border-top:1px solid #e8e8eb}
blockquote{margin:9px 0 14px;padding:8px 12px;border-left:3px solid #dbb46f;background:#fffbf4;color:#55462f;font-size:14px}
.answer-table{overflow-x:auto;border:1px solid #e6e6ea;border-radius:9px;max-width:100%}
table{font-size:13px;border-collapse:collapse;width:100%;line-height:1.65}
th,td{min-width:85px;vertical-align:top;padding:9px 11px;text-align:left}
th{background:#f7f7f9}
td{border-top:1px solid #ebebef}
td:first-child{font-weight:550}
</style>
