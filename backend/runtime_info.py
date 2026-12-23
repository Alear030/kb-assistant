"""Small, server-owned facts for the KB assistant and its web client."""
from datetime import datetime
from urllib.parse import urlsplit


def model_info(agent):
    """Only expose known labels, never the endpoint, client options or credentials."""
    params = agent.model_params
    endpoint = urlsplit(str(getattr(agent.agent_ai, 'base_url', '') or ''))
    provider = None
    if endpoint.hostname == 'opencode.ai' and endpoint.path.startswith('/inference/go/'):
        provider = 'OpenCode Go'
    thinking = (params.get('extra_body') or {}).get('thinking') or {}
    return {
        'model': params.get('model', agent.model_name),
        'provider': provider,
        'thinking': thinking.get('type') if isinstance(thinking, dict) else None,
        'effort': params.get('reasoning_effort'),
    }


def viewer_profile(library, authenticated):
    # BrowserGuard authenticates a single local account. It has no employee directory.
    if authenticated:
        return {'display': 'kb', 'department': None, 'source': '本机登录账号'}
    if library == 'demo':
        return {'display': '030', 'department': '产品部', 'source': '示例身份'}
    return None


def identity_note(info, profile):
    fields = ['【服务端运行信息】', '回答模型 ID ' + (info['model'] or '未知')]
    if info['provider']:
        fields.append('调用渠道 ' + info['provider'])
    mode = {'enabled': '开启', 'disabled': '关闭'}.get(info['thinking'])
    if mode:
        fields.append('思考模式配置为' + mode)
    if info['effort']:
        fields.append('请求的推理强度 ' + info['effort'])
    if profile:
        fields.append('当前用户的' + profile['source'] + ' ' + profile['display'])
        if profile['department']:
            fields.append('所属部门 ' + profile['department'])
    else:
        fields.append('当前用户身份未知')
    return '\n'.join(fields)


def clock_note():
    now = datetime.now().astimezone()
    offset = now.strftime('%z')
    return (f'【服务端当前时间】{now:%Y-%m-%d %H:%M:%S} '
            f'星期{"一二三四五六日"[now.weekday()]} UTC{offset[:3]}:{offset[3:]}')
