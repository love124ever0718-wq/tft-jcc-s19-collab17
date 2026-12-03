#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Life OS · Auto Chess — 枰间留痕 (S19 棱彩音乐盛典)
轻量级零依赖本地服务：
1. 提供静态界面访问 (http://127.0.0.1:5190)
2. 将所有记录持久化保存在 ./data/chronicle.json
3. 每次更新自动同步生成可读性极佳的 ./弈事手札_S19.md，天然融入 Life OS 文件夹与知识库
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import mimetypes
import os
import sys
import threading
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import lindo_service

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR / "data"
DATA_FILE = DATA_DIR / "chronicle.json"
LINDO_CACHE_FILE = DATA_DIR / "lindo_feed.json"
MARKDOWN_FILE = BASE_DIR / "弈事手札_S19.md"

DEFAULT_PORT = 5190

MOOD_LABELS = {
    "clear": "澄明 · 从容",
    "flow": "尽兴 · 沉浸",
    "explore": "求索 · 试阵",
    "wavering": "微澜 · 犹疑",
    "fatigued": "倦怠 · 勉强",
}

PERIOD_LABELS = {
    "morning": "晨光",
    "afternoon": "午后",
    "evening": "灯下",
    "latenight": "夜深",
}


def default_state() -> dict:
    return {
        "schemaVersion": 1,
        "season": "S19 · 棱彩音乐盛典",
        "updatedAt": None,
        "profile": {
            "defaultMode": "排位",
            "currentTier": "翡翠 IV",
            "currentLp": 0,
            "dailyGentleLimitMinutes": 120,
            "lateNightHour": 23,
            "customLineups": [],
            "customTags": [],
        },
        "entries": [],
        "insights": [
            {
                "id": "seed-boundary-1",
                "category": "boundary",
                "title": "夜深止弈，留白明日",
                "content": "若时过子夜或觉神思倦怠，当局终了便阖枰歇息，不以疲惫之身追逐胜负。",
                "createdAt": "2026-12-03",
                "pinned": True,
            },
            {
                "id": "seed-craft-1",
                "category": "craft",
                "title": "S19 棱彩初探：顺牌听曲，不强求硬玩",
                "content": "新季混音台机制百花齐放，前中期留意隐藏弈子解锁条件与来牌节奏，顺势定阵。",
                "createdAt": "2026-12-03",
                "pinned": True,
            },
        ],
    }


def ensure_data_files() -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not DATA_FILE.exists():
        state = default_state()
        save_state(state)
        return state
    try:
        raw = DATA_FILE.read_text(encoding="utf-8")
        state = json.loads(raw)
        if not isinstance(state, dict):
            raise ValueError("Invalid root JSON")
        base = default_state()
        base.update(state)
        if "profile" in state and isinstance(state["profile"], dict):
            merged_profile = default_state()["profile"]
            merged_profile.update(state["profile"])
            base["profile"] = merged_profile
        return base
    except Exception:
        state = default_state()
        save_state(state)
        return state


def render_markdown(state: dict) -> str:
    entries = sorted(
        state.get("entries", []),
        key=lambda x: x.get("playedAt", ""),
        reverse=True,
    )
    insights = state.get("insights", [])
    profile = state.get("profile", {})

    lines = [
        "# 枰间留痕 · 弈事手札",
        "",
        "> **Life OS / Auto Chess** · S19 棱彩音乐盛典  ",
        "> *珍视流逝的辰光，让每一局博弈沉淀为自己的回响。*",
        "",
    ]

    total = len(entries)
    if total == 0:
        lines.extend(
            [
                "## 赛季气象",
                "",
                "- **当前状态**：新季初启，尚无落笔记录。",
                f"- **当前刻度**：{profile.get('defaultMode', '排位')} · {profile.get('currentTier', '未定级')}",
                "",
            ]
        )
    else:
        placements = [int(e.get("placement", 5)) for e in entries if e.get("placement")]
        avg_place = sum(placements) / len(placements) if placements else 0.0
        top4 = sum(1 for p in placements if p <= 4)
        firsts = sum(1 for p in placements if p == 1)
        total_mins = sum(int(e.get("durationMinutes", 30) or 30) for e in entries)
        hours, mins = divmod(total_mins, 60)
        calm_count = sum(
            1 for e in entries if e.get("mood") in ("clear", "flow", "explore")
        )
        calm_rate = round((calm_count / total) * 100)
        time_str = f"{hours} 小时 {mins} 分" if hours > 0 else f"{mins} 分钟"

        lines.extend(
            [
                "## 赛季气象总览",
                "",
                "| 维度 | 沉淀记录 |",
                "| :--- | :--- |",
                f"| **驻足辰光** | {time_str}（共 {total} 局） |",
                f"| **平均顺位** | {avg_place:.2f} |",
                f"| **前四入席 / 登顶** | {round(top4 / total * 100)}%（{top4} 局） / 登顶 {firsts} 局 |",
                f"| **澄明与尽兴占比** | {calm_rate}% |",
                f"| **当前刻度** | {profile.get('currentTier', '未定级')}（{profile.get('currentLp', 0)} LP） |",
                "",
            ]
        )

    if insights:
        lines.extend(["## 拾遗与自我约定", ""])
        boundaries = [i for i in insights if i.get("category") == "boundary"]
        crafts = [i for i in insights if i.get("category") != "boundary"]
        if boundaries:
            lines.append("### 止弈边界 · 自我尊重")
            for item in boundaries:
                lines.append(f"- **{item.get('title', '')}**：{item.get('content', '')}")
            lines.append("")
        if crafts:
            lines.append("### S19 弈理拾遗")
            for item in crafts:
                lines.append(f"- **{item.get('title', '')}**：{item.get('content', '')}")
            lines.append("")

    lines.extend(["## 对局卷宗", ""])
    if not entries:
        lines.append("_待第一局落笔后，此处将自动汇入你的对局手札。_")
        lines.append("")
    else:
        for e in entries:
            played_at = (e.get("playedAt") or "")[:16].replace("T", " ")
            placement = e.get("placement", "-")
            lineup = e.get("lineup") or "随心混音"
            sub_lineup = e.get("secondaryTrait")
            lineup_full = f"{lineup} · {sub_lineup}" if sub_lineup else lineup
            mood = MOOD_LABELS.get(e.get("mood", "clear"), e.get("mood", ""))
            duration = e.get("durationMinutes", 32)
            mode = e.get("mode") or "排位"
            tier = e.get("tierSnapshot") or ""
            lp_delta = e.get("lpDelta")
            lp_str = ""
            if lp_delta is not None and lp_delta != "":
                try:
                    val = int(lp_delta)
                    lp_str = f" ({'+' if val >= 0 else ''}{val} LP)"
                except ValueError:
                    pass
            tags = e.get("tags") or []
            tag_str = " · ".join(f"`{t}`" for t in tags) if tags else ""
            note = (e.get("note") or "").strip()

            lines.append(f"### 第 {placement} 名 ｜ {lineup_full}  —  *{played_at}*")
            meta_parts = [f"心境：{mood}", f"时长：{duration} 分钟", f"模式：{mode}"]
            if tier and mode == "排位":
                meta_parts.append(f"刻度：{tier}{lp_str}")
            lines.append(f"- {' ｜ '.join(meta_parts)}")
            if tag_str:
                lines.append(f"- 印记：{tag_str}")
            if note:
                lines.append(f"- 寸心：{note}")
            lines.append("")

    now_str = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    lines.append("---")
    lines.append(f"*由「枰间留痕 · Life OS」自动同步于 {now_str}*")
    lines.append("")
    return "\n".join(lines)


def save_state(state: dict) -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    state["updatedAt"] = dt.datetime.now().isoformat(timespec="seconds")
    tmp_file = DATA_FILE.with_suffix(".tmp")
    tmp_file.write_text(
        json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    tmp_file.replace(DATA_FILE)
    MARKDOWN_FILE.write_text(render_markdown(state), encoding="utf-8")
    return state


STATE_LOCK = threading.Lock()


class ChronicleHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        # 保持终端安静整洁
        pass

    def _send_json(self, payload: dict, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(
                {
                    "ok": True,
                    "app": "life-os-auto-chess-s19",
                    "markdownFile": str(MARKDOWN_FILE.name),
                    "dataFile": "data/chronicle.json",
                }
            )
            return

        if path == "/api/state":
            with STATE_LOCK:
                state = ensure_data_files()
            self._send_json(state)
            return

        if path == "/api/lindo":
            qs = parse_qs(parsed.query)
            force = qs.get("refresh", ["0"])[0] == "1"
            with STATE_LOCK:
                feed = lindo_service.load_or_sync_cache(
                    LINDO_CACHE_FILE, force_refresh=force
                )
            self._send_json({"ok": True, "feed": feed})
            return

        # 静态资源路由
        if path in ("/", "/index.html"):
            target = STATIC_DIR / "index.html"
        else:
            rel = path.lstrip("/")
            target = (STATIC_DIR / rel).resolve()
            if not str(target).startswith(str(STATIC_DIR.resolve())):
                self.send_error(HTTPStatus.FORBIDDEN)
                return

        if not target.exists() or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        mime, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            mime = "text/html; charset=utf-8"
        elif not mime:
            mime = "application/octet-stream"

        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path not in (
            "/api/state",
            "/api/lindo/parse",
            "/api/lindo/delete",
            "/api/lindo/rss",
        ):
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        try:
            incoming = json.loads(raw)
            if not isinstance(incoming, dict):
                raise ValueError("Payload must be JSON object")
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return

        if parsed.path == "/api/lindo/parse":
            raw_text = (incoming.get("text") or "").strip()
            custom_title = (incoming.get("title") or "").strip()
            if not raw_text:
                self._send_json(
                    {"ok": False, "error": "粘贴内容不能为空"}, HTTPStatus.BAD_REQUEST
                )
                return
            with STATE_LOCK:
                result = lindo_service.ingest_smart_input(
                    LINDO_CACHE_FILE, raw_text, custom_title
                )
            status = HTTPStatus.OK if result.get("ok") else HTTPStatus.UNPROCESSABLE_ENTITY
            self._send_json(result, status)
            return

        if parsed.path == "/api/lindo/rss":
            rss_url = (incoming.get("rssUrl") or "").strip()
            with STATE_LOCK:
                feed = lindo_service.load_or_sync_cache(
                    LINDO_CACHE_FILE, force_refresh=True, custom_rss_url=rss_url
                )
            self._send_json({"ok": True, "feed": feed})
            return

        if parsed.path == "/api/lindo/delete":
            target_id = incoming.get("id")
            with STATE_LOCK:
                feed = lindo_service.load_or_sync_cache(
                    LINDO_CACHE_FILE, force_refresh=False
                )
                feed["articles"] = [
                    a for a in feed.get("articles", []) if a.get("id") != target_id
                ]
                LINDO_CACHE_FILE.write_text(
                    json.dumps(feed, ensure_ascii=False, indent=2), encoding="utf-8"
                )
            self._send_json({"ok": True, "feed": feed})
            return

        with STATE_LOCK:
            current = ensure_data_files()
            if "entries" in incoming and isinstance(incoming["entries"], list):
                current["entries"] = incoming["entries"]
            if "insights" in incoming and isinstance(incoming["insights"], list):
                current["insights"] = incoming["insights"]
            if "profile" in incoming and isinstance(incoming["profile"], dict):
                current["profile"].update(incoming["profile"])
            saved = save_state(current)

        self._send_json({"ok": True, "state": saved})


def is_already_running(port: int) -> bool:
    url = f"http://127.0.0.1:{port}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=0.8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("app") == "life-os-auto-chess-s19"
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser(description="枰间留痕 · Life OS Auto Chess")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="本地监听端口")
    parser.add_argument(
        "--no-browser", action="store_true", help="启动时不自动打开系统浏览器"
    )
    args = parser.parse_args()

    ensure_data_files()
    url = f"http://127.0.0.1:{args.port}"

    if is_already_running(args.port):
        print(f"「枰间留痕」已在运行中：{url}")
        if not args.no_browser:
            webbrowser.open(url)
        return

    server = ThreadingHTTPServer(("127.0.0.1", args.port), ChronicleHandler)
    print("──────────────────────────────────────────────")
    print("  LIFE OS · AUTO CHESS  ｜  枰间留痕 (S19)")
    print(f"  访问地址：{url}")
    print(f"  数据存档：{DATA_FILE.relative_to(BASE_DIR)}")
    print(f"  同步手札：{MARKDOWN_FILE.name}")
    print("  提示：保持此窗口开启即可自动落盘；按 Ctrl+C 可结束服务。")
    print("──────────────────────────────────────────────")

    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已阖卷存档，下次再会。")
        server.server_close()


if __name__ == "__main__":
    main()
