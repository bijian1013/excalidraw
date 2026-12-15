/**
 * AI Builder Lesson 2, Item 5 — the three test boards.
 *
 * The assignment requires: "an article with a flow chart, a code walkthrough,
 * a brainstorm". Items use the same typed model as the server (heading /
 * text / list / note / box / code / arrow). No positions — the strategies
 * compute them for 375 px.
 */

export const boards = {
  article: {
    id: "article",
    title: "带流程图的文章",
    items: [
      { id: "h1", type: "heading", text: "构建一个 AI Agent 的完整步骤", props: { level: 1 } },
      {
        id: "p1",
        type: "text",
        text: "从想法到上线，一个 agent 的诞生要经过四个阶段。每个阶段的产出会成为下一阶段的输入，评估不达标就要回到前面重新调整。",
      },
      { id: "b1", type: "box", text: "1 准备数据\n收集、清洗、切分" },
      { id: "b2", type: "box", text: "2 选择模型\n按任务与成本选型" },
      { id: "b3", type: "box", text: "3 接入工具\n搜索、代码、数据库" },
      { id: "b4", type: "box", text: "4 测试评估\nbadcase 归因与回归" },
      { id: "a1", type: "arrow", props: { from: "b1", to: "b2", label: "产出" } },
      { id: "a2", type: "arrow", props: { from: "b2", to: "b3", label: "产出" } },
      { id: "a3", type: "arrow", props: { from: "b3", to: "b4", label: "产出" } },
      { id: "a4", type: "arrow", props: { from: "b4", to: "b2", label: "不达标，重调" } },
      {
        id: "n1",
        type: "note",
        text: "提示：工具调用失败要有重试与降级，别让 agent 卡死",
      },
      {
        id: "p2",
        type: "text",
        text: "上线之后进入运营循环：监控质量、收集反馈、持续微调。评估阶段发现的 badcase 是最有价值的训练素材。",
      },
    ],
  },

  codewalk: {
    id: "codewalk",
    title: "代码讲解",
    items: [
      { id: "h1", type: "heading", text: "代码讲解：fib.py 的循环写法", props: { level: 1 } },
      {
        id: "c1",
        type: "code",
        text: "def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n\nfor i in range(10):\n    print(i, fib(i))",
      },
      {
        id: "p1",
        type: "text",
        text: "核心是第 3-5 行：用元组交换把上一轮和这一轮的状态同时更新，省去了临时变量。循环 n 次后 a 就是第 n 个斐波那契数。",
      },
      { id: "b1", type: "box", text: "输入 n\n确定要算第几项" },
      { id: "b2", type: "box", text: "循环计算\n状态滚动更新" },
      { id: "b3", type: "box", text: "返回 a\n拿到结果" },
      { id: "a1", type: "arrow", props: { from: "b1", to: "b2", label: "进入循环" } },
      { id: "a2", type: "arrow", props: { from: "b2", to: "b3", label: "n 次后" } },
      {
        id: "p2",
        type: "text",
        text: "运行输出：0 0、1 1、2 1、3 2、4 3、5 5、6 8、7 13、8 21、9 34 —— 注意第 0 项是 0，数列从索引 0 开始。",
      },
      { id: "n1", type: "note", text: "递归写法更优雅但会超时，见课后练习" },
    ],
  },

  brainstorm: {
    id: "brainstorm",
    title: "头脑风暴",
    items: [
      { id: "h1", type: "heading", text: "头脑风暴：白板还能加什么功能", props: { level: 1 } },
      {
        id: "p1",
        type: "text",
        text: "围绕三条主线自由发散，最后投票决定下个迭代先做哪个。",
      },
      { id: "b1", type: "box", text: "AI 能力\n自动排版增强\n语音转白板" },
      { id: "b2", type: "box", text: "协作能力\n多人光标\n评论与提及" },
      { id: "b3", type: "box", text: "移动端\n离线缓存\n手势快捷操作" },
      { id: "a1", type: "arrow", props: { from: "b1", to: "b2", label: "可组合" } },
      { id: "a2", type: "arrow", props: { from: "b2", to: "b3", label: "可组合" } },
      {
        id: "l1",
        type: "list",
        text: "自动排版增强：根据内容类型自动选模板\n多人光标：显示协作者的实时位置\n评论与提及：在元素上挂讨论\n离线缓存：地铁里也能画\n手势快捷操作：双指缩放+三指撤销\n语音转白板：说一句生成一框",
      },
      { id: "n1", type: "note", text: "投票最多的进入下个迭代" },
    ],
  },
};
