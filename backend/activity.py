"""Public run events for the KB web client. Keep provider-only content within the engine."""
import json
import re
from time import perf_counter

from session.channel_core import EventChannel

_PRIVATE = re.compile(r'^(?:api[_-]?key|authorization|cookie|set-cookie|access[_-]?token|refresh[_-]?token|password|secret|client_secret|reasoning_content|reasoning_delta|assistant_reasoning)$', re.I)
_CREDENTIAL = re.compile(r'(?i)\bBearer\s+[\w./+=-]+|\bsk-[a-z0-9_-]{18,}')


def public_value(value):
    if isinstance(value,dict):
        return {k:('••••' if _PRIVATE.match(k) else public_value(v)) for k,v in value.items()}
    if isinstance(value,list):
        return [public_value(v) for v in value]
    if isinstance(value,str):
        return _CREDENTIAL.sub('••••',value)
    return value


def payload(value):
    if isinstance(value,str):
        try:
            parsed=json.loads(value)
            if isinstance(parsed,(list,dict)):
                value=parsed
        except ValueError:
            pass
    return public_value(value)


def usage_fields(usage):
    if not isinstance(usage,dict):
        return {}
    fields={
        'input':usage.get('prompt_tokens',usage.get('input_tokens')),
        'output':usage.get('completion_tokens',usage.get('output_tokens')),
        'total':usage.get('total_tokens'),
        'reasoning':(usage.get('completion_tokens_details') or {}).get('reasoning_tokens'),
        'cost':usage.get('cost_usd') if usage.get('cost_usd') is not None else usage.get('cost'),
        'list_cost':(usage.get('opencode') or {}).get('list_cost'),
    }
    values={k:v for k,v in fields.items() if type(v) in (int,float) and v>=0}
    currency='USD' if usage.get('cost_usd') is not None else usage.get('currency')
    if isinstance(currency,str) and re.fullmatch('[A-Z]{3}',currency):
        values['currency']=currency
    return values


class ActivityChannel(EventChannel):
    """Filter before both live delivery and replay. Never stream a reasoning delta to KB."""
    def __init__(self):
        super().__init__()
        self.turn_at=self.model_at=self.thinking_at=None

    def publish(self,event):
        name=event['event']
        body=event.get('content') or {}
        now=perf_counter()
        if name=='LoopStart':
            self.turn_at=now
        elif name=='ModelStart':
            self.model_at=now
            self.thinking_at=None
        elif name=='AssistantThinking':
            if self.thinking_at is not None:
                return
            self.thinking_at=now
            name,body='ThinkingStart',{}
        elif name=='AssistantThinkingStreamEnd':
            if self.thinking_at is None:
                return
            name='ThinkingEnd'
            body={'duration_ms':round((now-self.thinking_at)*1000)}
            self.thinking_at=None
        elif name=='AssistantToolCallUpdate':
            if (body.get('tool_call_error') or {}).get('error')=='tool_interrupted':
                # The engine repairs the preceding cancelled round before starting this one.
                return
            body={k:payload(v) for k,v in body.items() if k in {
                'tool_call_id','tool_call_name','tool_call_state','tool_call_args',
                'tool_call_error','tool_call_return','tool_func_ms','model_args','model_truncated'}}
        elif name=='StreamEnd':
            body={'usage':usage_fields(body.get('usage')),'error':bool(body.get('error')),
                  'finish_reason':body.get('finish_reason')}
            if self.model_at is not None:
                body['duration_ms']=round((now-self.model_at)*1000)
        elif name=='SystemError':
            body=public_value(body)
        elif name=='LoopEnd' and self.turn_at is not None:
            body={'duration_ms':round((now-self.turn_at)*1000)}
        return super().publish(dict(event,event=name,content=body))
