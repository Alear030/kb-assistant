<script setup>
import {computed, h} from 'vue'
import {sourceRuns} from '../sourceText.js'

const props=defineProps({text:{type:String,required:true},sid:{type:String,required:true},marker:Object})
const runs=computed(()=>sourceRuns(props.text))
// A single <mark> can cross styles. The text is always passed to Vue as text.
const Render=()=>{
  const {start,end}=props.marker || {}
  const slice=(a,b)=>runs.value.filter(r=>r.end>a && r.start<b).map(r=>{
    const value=props.text.slice(Math.max(a,r.start),Math.min(b,r.end))
    if (!r.kind) return value
    if (r.kind==='strong'||r.kind==='code') return h(r.kind,value)
    return h('span',{class:'md-'+r.kind,'aria-hidden':true},value)
  })
  const content=start===undefined ? slice(0,props.text.length)
    : [...slice(0,start),h('mark',slice(start,end)),...slice(end,props.text.length)]
  return h('p',{'data-paragraph':props.sid},content)
}
</script>
<template><Render/></template>
