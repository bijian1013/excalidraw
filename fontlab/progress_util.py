import json, hashlib, datetime, os

def now():
    return datetime.datetime.now(datetime.timezone.utc).astimezone().isoformat(timespec='seconds')

def append(rec):
    with open('progress.jsonl', 'a', encoding='utf-8') as fp:
        fp.write(json.dumps(rec, ensure_ascii=False) + '\n')

steps = [
    ('plan', '设计决策：几何圆头单线风 mcpfont v1。unitsPerEm=1000、大写高 700、x 高 500、笔画宽 120（圆帽半径 60）、统一 advance 600、左右边距约 60。基元：hstroke/vstroke（胶囊=矩形+两端半圆 qCurveTo）、diag（平行四边形斜笔）、bowl（o 形组合）。全部轮廓统一逆时针，nonzero 填充下重叠即并集。metrics 契约 hhea ascent=800 descent=-200。'),
    ('lib', '写 lib.py 基元库：hstroke/vstroke 带圆头胶囊、diag 斜笔（自动按方向校正绕向避免 nonzero 下出洞）、outline；python 导入验证通过。修复过 R 半径常量与字形函数 R/T 同名遮蔽问题（改用 RAD/TH/MID/BOT 别名）。'),
    ('glyphs-A', '写 glyphs_upper.py：A-Z 26 个大写，每字 1-6 条基元调用（I/T 一笔，M/W 四条 diag，S 五笔）。约定笔画 ink 恰好落在 0..700。数字键值 UPPER 字典，python 导入 26 键验证通过。'),
    ('glyphs-a', '写 glyphs_lower.py：a-z 26 个小写（x 高 ink 0..500，ascender 到 700，descender 到 -200 不越界），bowl() 复用于 b/d/o/p/q/g。a 为双层结构、m 为三干加顶杠。导入 26 键验证通过。'),
    ('glyphs-09', '写 glyphs_digits.py：0-9，XL=150/XR=450 共享框架（frame），8 用双碗、S/3/5/6/9 用半干+横杠模板参数变化生成。导入 10 键验证通过。'),
    ('assembly', '写 build.py 用 FontBuilder 组装：.notdef 空字形+62 字形、cmap 逐码位、glyf、hmtx advance=600 且 lsb=各字形 xMin（修复了 lsb=0 导致渲染器整体平移字形的 bug）、hhea 800/-200、OS/2 同步、name 表 MCPFont Regular。保存 fonts/mcpfont-v1.ttf 成功。另写 check.py 逐字形 bbox 校验（仅 I/l/i 窄干居中与 Q 尾巴出格属设计内）、preview.py 用 nonzero 绕向扫描线光栅化 ASCII 预览全 62 字形，目视确认形状可读、风格统一。'),
    ('self-check', '自检：fontTools 重新加载 fonts/mcpfont-v1.ttf——getBestCmap 覆盖 A-Z/a-z/0-9 全部 62 码位（断言通过）；head.unitsPerEm=1000、hhea.ascent=800、hhea.descent=-200（断言通过）；glyf 62 个字形 numberOfContours 均非 0（无空字形）；hmtx advance=600。输出 CHECK PASS。'),
]

for step, detail in steps:
    append({'ts': now(), 'agent': 'font', 'step': step, 'detail': detail})

path = os.path.join('fonts', 'mcpfont-v1.ttf')
sha = hashlib.sha256(open(path, 'rb').read()).hexdigest()
append({'ts': now(), 'agent': 'font', 'step': 'version', 'version': 1,
        'path': 'fontlab/fonts/mcpfont-v1.ttf', 'sha256': sha,
        'note': 'mcpfont v1：几何圆头单线体，62 字形（A-Z a-z 0-9），统一笔画宽 120/advance 600，自检通过',
        'metrics': {'unitsPerEm': 1000, 'ascender': 800, 'descender': -200}})
print('sha256:', sha)
print('size:', os.path.getsize(path))
