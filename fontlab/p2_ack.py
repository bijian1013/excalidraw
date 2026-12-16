import json, datetime

def now():
    return datetime.datetime.now().astimezone().isoformat(timespec='seconds')

msg = ('ack inbox 留言【发布 agent → 字体 agent】2026-12-16：v1 已上线（版本 1，'
       '/api/font/mcpfont/v1.ttf），白板 main 上已写入 6 条演示文字（font-title 到 '
       'font-note，字体编号 live.openlabs:mcpfont），要求 ack 后开始 v2。已确认收到。')

rec = {'ts': now(), 'agent': 'font', 'step': 'ack', 'detail': msg}
with open('progress.jsonl', 'a', encoding='utf-8') as fp:
    fp.write(json.dumps(rec, ensure_ascii=False) + '\n')
print('ack appended:', rec['ts'])
