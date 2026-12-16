import json, hashlib, os, time, datetime

def now():
    return datetime.datetime.now().astimezone().isoformat(timespec='seconds')

def append(rec):
    with open('progress.jsonl', 'a', encoding='utf-8') as fp:
        fp.write(json.dumps(rec, ensure_ascii=False) + '\n')
    print('appended:', rec['step'], rec['ts'])

append({'ts': now(), 'agent': 'font', 'step': 'v2-design',
        'detail': 'v2 设计决策：主攻弧线化。lib.py 新增两个基元——ring（真椭圆环：外圈 CCW + 内圈 CW 双轮廓）和 arc_stroke（中心线椭圆弧的胶囊描边：法向偏移 ±60、采样点作 qCurveTo 控制点、圆头端帽可选平头 flat）。笔画宽/advance/高度系统与 v1 完全一致，字符集仍 62 个。'})
time.sleep(1.1)

append({'ts': now(), 'agent': 'font', 'step': 'v2-glyphs',
        'detail': '弧线化字形清单：O/o/0/8 改真圆环；C/G/c 为单笔开弧；b/d/p/q 碗改平头半环弧（切面贴齐字干）；B/D/P 双碗/大碗弧化；S/s 改经典双弧（上弧 45°..270° + 下弧 225°..450°，终端右上/左下，对称性修正）；2/3/5/6/9 改弧+环模板（6=环+顶部钩弧、9=环+尾钩、2=顶弧+斜腿、5=顶杠+上干+底弧）；J/j 钩改弧；a 改单层几何 a（环+右干）；e=c 弧+横杠；g=环+干+尾。其余字形（A E F H I K L M N T U V W X Y Z f h i k l m n r t u v w x y z 1 4 7）沿用 v1 结构。'})
time.sleep(1.1)

append({'ts': now(), 'agent': 'font', 'step': 'v2-fix',
        'detail': '修复 v1 遗留 bug：lib.py 的 hstroke/vstroke 圆头端帽几何写错了——轮廓从角点出发、端帽曲线穿过中心线，导致笔画端部内凹成缺口（v1 粗栅格预览因 flatten 解码 bug 掩盖了此问题）。v2 重写为真半圆端帽（四分之一圆弧两个 qCurveTo，控制点在圆弧角点）。同时重写 preview.py：改用 fontTools BasePen 正确解码 TrueType 多控制点 qCurveTo/隐含 on-curve 点，nonzero 绕向栅格化，预览可信。'})
time.sleep(1.1)

append({'ts': now(), 'agent': 'font', 'step': 'self-check',
        'detail': '自检（fontTools 重载 fonts/mcpfont-v2.ttf）：getBestCmap 覆盖 A-Z/a-z/0-9 全 62 码位断言通过；unitsPerEm=1000、hhea ascent=800/descent=-200 断言通过；glyf 62 字形 contours 非零（无空字形）；check.py bbox 校验仅设计内出格（I/l/i 窄干居中、Q 尾 580、j 沉至 -200、S 50..550），无越界；preview.py ASCII 目检 62 字形全部可读、弧线平滑、无绕向空洞、风格统一（粗细恒 120）。'})
time.sleep(1.1)

path = os.path.join('fonts', 'mcpfont-v2.ttf')
data = open(path, 'rb').read()
sha = hashlib.sha256(data).hexdigest()
append({'ts': now(), 'agent': 'font', 'step': 'version', 'version': 2,
        'path': 'fontlab/fonts/mcpfont-v2.ttf', 'sha256': sha,
        'bytes': len(data),
        'note': 'mcpfont v2：真弧线版——碗/环/曲笔全部改真圆弧（ring/arc_stroke 基元），修复 v1 端帽内凹 bug，S/s/2/3/5/6/9 重构，62 字形自检通过',
        'metrics': {'unitsPerEm': 1000, 'ascender': 800, 'descender': -200, 'lineHeight': 1.25}})
print('sha256:', sha)
print('bytes:', len(data))
