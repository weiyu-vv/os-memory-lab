"""生成 docs/figs 下的 7 张报告/PPT 图。

数据全部读自 docs/traces/ 的轨迹 JSON，保证图、轨迹、程序输出同源。
依赖：Python 3 + Pillow（scripts/make_figures.py 不参与运行时）。
运行：python scripts/make_figures.py
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "figs"
TRACES = ROOT / "docs" / "traces"

W = 1200
M = 56

INK = "#1f2937"
MUTED = "#4b5563"
FAINT = "#6b7280"
BLUE = "#2563eb"
ORANGE = "#c2410c"
GREEN = "#15803d"
RED = "#b91c1c"
FREE_FILL = "#e3f3e8"
FREE_LINE = "#2f855a"
USED_FILL = "#e8effc"
USED_LINE = "#3b5bdb"
USED_TEXT = "#1e3a8a"
FREE_TEXT = "#1c4532"
BG = "#ffffff"

FONT_REG = "C:/Windows/Fonts/msyh.ttc"
FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"

_font_cache: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    key = (size, bold)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)
    return _font_cache[key]


# ---------------------------------------------------------------- traces


def load_trace(relpath: str) -> dict:
    return json.loads((TRACES / relpath).read_text(encoding="utf-8"))


def entry(data: dict, step: int, strategy: str = "first") -> dict:
    """member2 的 trace 是 {first:{trace}, best:{trace}}；member3 是 {trace}。"""
    if "first" in data:
        trace = data[strategy]["trace"]
    else:
        trace = data["trace"]
    return next(e for e in trace if e["step"] == step)


def fmt_free(metrics: dict) -> str:
    return (
        f"freeTotal {metrics['freeTotal']}，maxFreeBlock {metrics['maxFreeBlock']}，"
        f"freeBlockCount {metrics['freeBlockCount']}，usedTotal {metrics['usedTotal']}"
    )


# ---------------------------------------------------------------- drawing


def row_height(row: dict) -> int:
    h = 34 + (28 if row.get("markers") else 0)
    h += 56 + 34
    h += len(row["note"]) * 24
    h += 24
    return h


def draw_row(draw: ImageDraw.ImageDraw, y: int, row: dict, capacity: int) -> int:
    title = row["title"]
    draw.text((M, y), title, font=font(18, True), fill=INK)
    if row.get("status"):
        tw = draw.textlength(title, font=font(18, True))
        draw.text(
            (M + tw + 18, y + 2),
            row["status"],
            font=font(16, True),
            fill=row.get("status_color", MUTED),
        )

    bar_x, bar_w, bar_h = M, W - 2 * M, 56
    bar_y = y + 34 + (28 if row.get("markers") else 0)

    blocks = row["blocks"]

    def px(value: float) -> float:
        return bar_x + value / capacity * bar_w

    for b in blocks:
        x0, x1 = px(b["start"]), px(b["start"] + b["size"])
        free = b["state"] == "free"
        draw.rectangle(
            [x0, bar_y, x1, bar_y + bar_h],
            fill=FREE_FILL if free else USED_FILL,
            outline=FREE_LINE if free else USED_LINE,
            width=2,
        )
        cx = (x0 + x1) / 2
        label = "空闲" if free else f"#{b['id']}"
        color = FREE_TEXT if free else USED_TEXT
        draw.text((cx, bar_y + bar_h / 2 - 10), label, font=font(15, True), fill=color, anchor="mm")
        draw.text(
            (cx, bar_y + bar_h / 2 + 10),
            str(b["size"]),
            font=font(14),
            fill=color,
            anchor="mm",
        )

    for start, size, color in row.get("highlights", []):
        draw.rectangle(
            [px(start) - 3, bar_y - 3, px(start + size) + 3, bar_y + bar_h + 3],
            outline=color,
            width=4,
        )

    for start, size, text, color in row.get("markers", []):
        cx = px(start + size / 2)
        draw.text((cx, bar_y - 10), text, font=font(15, True), fill=color, anchor="mb")
        draw.polygon([(cx - 6, bar_y - 8), (cx + 6, bar_y - 8), (cx, bar_y - 1)], fill=color)

    last_label = -999.0
    for start in sorted({b["start"] for b in blocks} | {capacity}):
        x = px(start)
        draw.line([x, bar_y + bar_h, x, bar_y + bar_h + 6], fill=FAINT, width=2)
        if x - last_label >= 46:
            draw.text((x, bar_y + bar_h + 10), str(start), font=font(15), fill=FAINT, anchor="ma")
            last_label = x

    note_y = bar_y + bar_h + 40
    for line in row["note"]:
        draw.text((M, note_y), line, font=font(15), fill=MUTED)
        note_y += 24

    return y + row_height(row)


def new_layout_canvas(title: str, subtitle: str, rows: list[dict]) -> tuple[Image.Image, ImageDraw.ImageDraw, int]:
    height = 122 + sum(row_height(r) for r in rows) + 70
    img = Image.new("RGB", (W, height), BG)
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, W, 6], fill=BLUE)
    draw.text((M, 30), title, font=font(25, True), fill=INK)
    draw.text((M, 74), subtitle, font=font(15), fill=MUTED)
    return img, draw, height


def finish_layout(img: Image.Image, draw: ImageDraw.ImageDraw, height: int, source: str) -> None:
    y = height - 58
    x = M
    for label, fill, line in [("已分配", USED_FILL, USED_LINE), ("空闲", FREE_FILL, FREE_LINE)]:
        draw.rectangle([x, y + 4, x + 22, y + 24], fill=fill, outline=line, width=2)
        draw.text((x + 30, y + 2), label, font=font(15), fill=MUTED)
        x += 30 + draw.textlength(label, font=font(15)) + 28
    draw.text((W - M, y + 3), source, font=font(14), fill=FAINT, anchor="ra")


def layout_figure(title: str, subtitle: str, capacity: int, rows: list[dict], source: str, filename: str) -> None:
    img, draw, height = new_layout_canvas(title, subtitle, rows)
    y = 122
    for row in rows:
        y = draw_row(draw, y, row, capacity)
    finish_layout(img, draw, height, source)
    img.save(OUT / filename, "PNG", optimize=True)


# ---------------------------------------------------------------- figures


def c1_figure() -> None:
    data = load_trace("member2-results/C1-fragment-fail.json")
    ff, bf = entry(data, 8, "first"), entry(data, 8, "best")
    rows = [
        {
            "title": "首次适应 FF",
            "status": "第 8 步申请 #6(35) → 失败 no_fit（外部碎片）",
            "status_color": RED,
            "blocks": ff["blocks"],
            "highlights": [(50, 25, GREEN)],
            "markers": [(50, 25, "最大空闲块 25", GREEN)],
            "note": [
                "空闲块 [20,40) 20 与 [50,75) 25：freeTotal 45 ≥ 35，但 maxFreeBlock 25 < 35，无法连续分配。",
                "失败前后的分区逐块相同（失败不改状态）。",
            ],
        },
        {
            "title": "最佳适应 BF",
            "status": "第 8 步申请 #6(35) → 成功，分配到 [0,35)",
            "status_color": GREEN,
            "blocks": bf["blocks"],
            "note": [
                "从 [0,40) 切出 [0,35)，留下 [35,40)；freeTotal 10，maxFreeBlock 5。",
                "同一初始状态、同一申请，仅选块规则不同，结果相反。",
            ],
        },
    ]
    layout_figure(
        "C1 第 8 步：申请 35 时首次适应失败，最佳适应成功",
        "内存 100；两策略空闲总量都是 45，差别只在最大空闲块（25 vs 40）",
        100,
        rows,
        "数据：docs/traces/member2-results/C1-fragment-fail.json 第 8 步",
        "C1-失败步布局.png",
    )


def c2_figure() -> None:
    data = load_trace("member2-results/C2-divergence.json")
    before = entry(data, 6, "first")
    ff, bf = entry(data, 7, "first"), entry(data, 7, "best")
    rows = [
        {
            "title": "第 7 步前（两策略状态相同）",
            "status": "申请 #5(20) 之前",
            "status_color": MUTED,
            "blocks": before["blocks"],
            "highlights": [(0, 40, BLUE), (50, 25, ORANGE)],
            "markers": [(0, 40, "FF 选中 [0,40)", BLUE), (50, 25, "BF 选中 [50,75)", ORANGE)],
            "note": [
                "两个空闲块都够放 20；首次适应取地址最低的第一个，最佳适应取最小的那一个。",
            ],
        },
        {
            "title": "第 7 步后 · 首次适应",
            "status": "申请 20 成功",
            "status_color": GREEN,
            "blocks": ff["blocks"],
            "highlights": [(0, 20, BLUE)],
            "note": [
                "从 [0,40) 切出 [0,20)，余 [20,40)；freeTotal 45，maxFreeBlock 25。",
            ],
        },
        {
            "title": "第 7 步后 · 最佳适应",
            "status": "申请 20 成功",
            "status_color": GREEN,
            "blocks": bf["blocks"],
            "highlights": [(50, 20, ORANGE)],
            "note": [
                "从 [50,75) 切出 [50,70)，余 [70,75)；freeTotal 45，maxFreeBlock 40。",
                "布局从这一步起分叉，第 8 步释放 #2 后最大空闲块变成 55 与 50。",
            ],
        },
    ]
    layout_figure(
        "C2 第 7 步：两种策略选中的空闲块不同",
        "同一个状态、同一个申请 #5(20)；首次适应选 [0,40)，最佳适应选 [50,75)",
        100,
        rows,
        "数据：docs/traces/member2-results/C2-divergence.json 第 6、7 步",
        "C2-分叉点.png",
    )


def c3_figure() -> None:
    main = load_trace("member2-results/C3-order-sensitive.json")
    pooled = load_trace("member2-results/C3-order-sensitive-pooled.json")
    main_end = entry(main, 11, "first")
    pooled_end = entry(pooled, 11, "first")
    rows = [
        {
            "title": "主序列（释放 1 → 3 → 2）第 11 步后",
            "status": "申请 #7(21) 失败；#8(30) 成功",
            "status_color": RED,
            "blocks": main_end["blocks"],
            "note": [
                "第 9 步 freeTotal 20 < 21，#7 失败；第 10 步释放 #2 合并出 [20,50)，第 11 步 #8 成功。",
            ],
        },
        {
            "title": "变体 pooled（释放 1 → 2 → 3）第 11 步后",
            "status": "申请 #7(21) 成功；#8(30) 失败",
            "status_color": RED,
            "blocks": pooled_end["blocks"],
            "note": [
                "第 8 步已合出 [0,50)；第 10 步 #7 成功，第 11 步 freeTotal 9 < 30，#8 失败。",
                "两序列只在释放顺序上不同，两种策略各自结果一致。",
            ],
        },
    ]
    layout_figure(
        "C3 顺序敏感：释放顺序不同，#7 与 #8 的结果相反",
        "内存 80；两种策略在这组序列上不分叉，差别来自释放顺序",
        80,
        rows,
        "数据：docs/traces/member2-results/C3-order-sensitive{,-pooled}.json 第 11 步",
        "C3-两种顺序.png",
    )


def merge_figure(case: str, title: str, subtitle: str, before_step: int, after_step: int, before_note: str, after_note: str) -> None:
    data = load_trace(f"member3-results/{case}.json")
    before, after = entry(data, before_step), entry(data, after_step)
    op_cn = {"alloc": "申请", "free": "释放"}
    rows = [
        {
            "title": f"第 {before_step} 步后（{op_cn.get(before['op'], before['op'])} #{before['id']}）",
            "status": before_note,
            "status_color": MUTED,
            "blocks": before["blocks"],
            "note": [f"第 {before_step} 步后：{fmt_free(before['metrics'])}。"],
        },
        {
            "title": f"第 {after_step} 步后（{op_cn.get(after['op'], after['op'])} #{after['id']}）",
            "status": after_note,
            "status_color": GREEN,
            "blocks": after["blocks"],
            "highlights": [(0, after["metrics"]["maxFreeBlock"], GREEN)] if after["metrics"]["maxFreeBlock"] else [],
            "note": [f"第 {after_step} 步后：{fmt_free(after['metrics'])}。"],
        },
    ]
    layout_figure(
        title,
        subtitle,
        60,
        rows,
        f"数据：docs/traces/member3-results/{case}.json 第 {before_step}、{after_step} 步",
        f"合并-{ {'merge-left': '左侧', 'merge-right': '右侧', 'merge-both': '两侧'}[case] }.png",
    )


def metrics_figure() -> None:
    c1 = load_trace("member2-results/C1-fragment-fail.json")
    c2 = load_trace("member2-results/C2-divergence.json")
    c3 = load_trace("member2-results/C3-order-sensitive.json")
    data = [
        ("C1", entry(c1, 8, "first")["metrics"], entry(c1, 8, "best")["metrics"]),
        ("C2", entry(c2, 9, "first")["metrics"], entry(c2, 9, "best")["metrics"]),
        ("C3", entry(c3, 9, "first")["metrics"], entry(c3, 9, "best")["metrics"]),
    ]
    panels = [
        ("空闲总量 freeTotal（单位）", "freeTotal", 60, 20),
        ("最大空闲块 maxFreeBlock（单位）", "maxFreeBlock", 60, 20),
        ("空闲块数 freeBlockCount（个）", "freeBlockCount", 3, 1),
        ("已分配量 usedTotal（单位）", "usedTotal", 100, 25),
    ]

    height = 760
    img = Image.new("RGB", (W, height), BG)
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, W, 6], fill=BLUE)
    draw.text((M, 28), "三组关键步的四项指标对比（首次适应 vs 最佳适应）", font=font(24, True), fill=INK)
    draw.text(
        (M, 70),
        "C1 第 8 步、C2 第 9 步、C3 第 9 步操作后；四项指标分开报告，不合成单一数字",
        font=font(15),
        fill=MUTED,
    )

    lx = W - M
    for label, color in [("最佳适应 BF", ORANGE), ("首次适应 FF", BLUE)]:
        tw = draw.textlength(label, font=font(15, True))
        lx -= tw
        draw.text((lx, 42), label, font=font(15, True), fill=color)
        lx -= 22
        draw.rectangle([lx, 46, lx + 14, 60], fill=color)
        lx -= 26

    panel_w, panel_h = 524, 250
    gap_x, gap_y = 40, 44
    top = 132

    for index, (title, key, ymax, ystep) in enumerate(panels):
        col, row = index % 2, index // 2
        px = M + col * (panel_w + gap_x)
        py = top + row * (panel_h + gap_y)
        draw.text((px, py), title, font=font(16, True), fill=INK)

        plot_left, plot_right = px + 50, px + panel_w - 12
        plot_top, plot_bottom = py + 54, py + 196
        plot_w, plot_h = plot_right - plot_left, plot_bottom - plot_top

        # grid + y labels
        tick_values = list(range(0, ymax + 1, ystep))
        for value in tick_values:
            gy = plot_bottom - value / ymax * plot_h
            draw.line([plot_left, gy, plot_right, gy], fill="#eef1f5", width=1)
            draw.text((plot_left - 8, gy), str(value), font=font(14), fill=FAINT, anchor="rm")

        band = plot_w / len(data)
        bar_w = band * 0.27
        for i, (case, ff_m, bf_m) in enumerate(data):
            center = plot_left + (i + 0.5) * band
            for offset, value, color in [(-bar_w - 2, ff_m[key], BLUE), (2, bf_m[key], ORANGE)]:
                x0 = center + offset
                bar_h = value / ymax * plot_h if ymax else 0
                if bar_h > 0:
                    draw.rectangle([x0, plot_bottom - bar_h, x0 + bar_w, plot_bottom], fill=color)
                draw.text(
                    (x0 + bar_w / 2, plot_bottom - bar_h - 4),
                    str(value),
                    font=font(14),
                    fill=INK,
                    anchor="mb",
                )
            draw.text(
                (center, plot_bottom + 12),
                f"{case} 第 { {'C1': 8, 'C2': 9, 'C3': 9}[case] } 步",
                font=font(15),
                fill=MUTED,
                anchor="ma",
            )

        draw.line([plot_left, plot_top - 6, plot_left, plot_bottom], fill="#cbd5e1", width=2)
        draw.line([plot_left, plot_bottom, plot_right, plot_bottom], fill="#cbd5e1", width=2)

    draw.text(
        (M, height - 56),
        "读图：每根柱是所在案例关键步操作后的指标；蓝柱为首次适应，橙柱为最佳适应；C3 两种策略数值相同。",
        font=font(15),
        fill=MUTED,
    )
    draw.text(
        (W - M, height - 28),
        "数据：docs/traces/member2-results/（C1、C2、C3 轨迹）",
        font=font(14),
        fill=FAINT,
        anchor="ra",
    )
    img.save(OUT / "指标对比.png", "PNG", optimize=True)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    c1_figure()
    c2_figure()
    c3_figure()
    merge_figure(
        "merge-left",
        "释放合并 · 仅左侧合并",
        "内存 60；释放 #2 时左邻 [0,20) 已空闲，右邻 #3 占用",
        4,
        5,
        "无合并：#1 右邻 #2 仍占用",
        "仅左侧合并",
    )
    merge_figure(
        "merge-right",
        "释放合并 · 仅右侧合并",
        "内存 60；释放 #1 时右邻 [20,40) 已空闲，左侧无块",
        4,
        5,
        "无合并：#2 两侧 #1、#3 都占用",
        "仅右侧合并",
    )
    merge_figure(
        "merge-both",
        "释放合并 · 两侧同时合并",
        "内存 60；释放 #1 时左邻 [0,20) 与右邻 [40,60) 都空闲",
        3,
        4,
        "中间 #1 仍占用，暂不合并",
        "两侧同时合并",
    )
    metrics_figure()
    print("已生成：")
    for path in sorted(OUT.glob("*.png")):
        with Image.open(path) as img:
            print(f"  {path.name}  {img.width}x{img.height}  {path.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
