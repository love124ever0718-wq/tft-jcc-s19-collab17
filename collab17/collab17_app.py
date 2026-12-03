#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Life OS · Auto Chess — 合奏十七 · 演武堂 (S19 棱彩音乐盛典)
独立运行的专项练习与实战速锁终端 (默认端口 http://127.0.0.1:5191)

与「枰间留痕」(http://127.0.0.1:5190) 深度数据互通：
1. 直接读写同一份 ../data/chronicle.json 对局卷宗与个人段位刻度 (profile)
2. 每次落笔同步更新 ../弈事手札_S19.md，无缝融入 Obsidian / Life OS 知识库
3. 共享读取 ../data/lindo_feed.json 中的 S19 攻略新谱
4. 专项演武元数据独立镜像于 ../data/collab17_practice.json（按对局 ID 关联，互不覆盖）
5. 支持按需实时拉取 tactics.tools 最新 S19 合奏组合与弈子大数据 (../data/tactics_collab_stats.json)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import mimetypes
import re
import subprocess
import sys
import threading
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

APP_DIR = Path(__file__).resolve().parent
ROOT_DIR = APP_DIR.parent
STATIC_DIR = APP_DIR / "static"
SHARED_DATA_DIR = ROOT_DIR / "data"

CHRONICLE_FILE = SHARED_DATA_DIR / "chronicle.json"
PRACTICE_META_FILE = SHARED_DATA_DIR / "collab17_practice.json"
TACTICS_CACHE_FILE = SHARED_DATA_DIR / "tactics_collab_stats.json"
LINDO_CACHE_FILE = SHARED_DATA_DIR / "lindo_feed.json"
MARKDOWN_FILE = ROOT_DIR / "弈事手札_S19.md"

# 复用根目录 app.py 的 Markdown 渲染与默认结构，确保两套程序生成的手札格式完全一致
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

try:
    import app as chronicle_app  # type: ignore
except Exception:
    chronicle_app = None

DEFAULT_PORT = 5191
CHRONICLE_PORT = 5190
IO_LOCK = threading.Lock()


def load_chronicle_state() -> dict:
    if chronicle_app is not None:
        return chronicle_app.ensure_data_files()

    SHARED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    if CHRONICLE_FILE.exists():
        try:
            return json.loads(CHRONICLE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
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
        "insights": [],
    }


def save_chronicle_state(state: dict) -> dict:
    if chronicle_app is not None:
        return chronicle_app.save_state(state)

    SHARED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    state["updatedAt"] = dt.datetime.now().isoformat(timespec="seconds")
    tmp = CHRONICLE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(CHRONICLE_FILE)
    return state


def load_practice_meta() -> dict:
    SHARED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    default_meta = {
        "schemaVersion": 1,
        "updatedAt": None,
        "activeSession": {
            "lockedGroupId": 36,
            "equipBias": "balanced",
            "selectedVariantId": "standard_jazz17",
            "emblems": [],
            "inspirationCount": 0,
        },
        "recordsByEntryId": {},
        "bookmarks": [],
    }
    if not PRACTICE_META_FILE.exists():
        return default_meta
    try:
        data = json.loads(PRACTICE_META_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return default_meta
        merged = {**default_meta, **data}
        if isinstance(data.get("activeSession"), dict):
            merged["activeSession"] = {
                **default_meta["activeSession"],
                **data["activeSession"],
            }
        if not isinstance(merged.get("recordsByEntryId"), dict):
            merged["recordsByEntryId"] = {}
        return merged
    except Exception:
        return default_meta


def save_practice_meta(meta: dict) -> dict:
    SHARED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    meta["updatedAt"] = dt.datetime.now().isoformat(timespec="seconds")
    tmp = PRACTICE_META_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(PRACTICE_META_FILE)
    return meta


def load_tactics_stats(force_refresh: bool = False) -> dict:
    if not force_refresh and TACTICS_CACHE_FILE.exists():
        try:
            return json.loads(TACTICS_CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass

    if force_refresh:
        try:
            s19_zh_raw = subprocess.run(
                [
                    "curl",
                    "-sL",
                    "--max-time",
                    "12",
                    "-A",
                    "Mozilla/5.0",
                    "https://ap.tft.tools/static/s19/zh.js",
                ],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
            zh_items = {}
            dec = json.JSONDecoder()
            for m in re.finditer(r"window\.(\w+)\s*=\s*", s19_zh_raw):
                idx = m.end()
                if idx < len(s19_zh_raw) and s19_zh_raw[idx] == "{":
                    obj, _ = dec.raw_decode(s19_zh_raw[idx:])
                    if m.group(1) == "s19Itemsi18n":
                        zh_items = obj

            ex_html = subprocess.run(
                [
                    "curl",
                    "-sL",
                    "--max-time",
                    "15",
                    "-A",
                    "Mozilla/5.0",
                    "https://tactics.tools/zh/exalted",
                ],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
            m_nd = re.search(
                r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', ex_html, re.S
            )
            if m_nd:
                nd = json.loads(m_nd.group(1))
                sd = nd["props"]["pageProps"]["statsData"]
                collab_by_group = {}
                for row in sd.get("exalteds", []):
                    g_idx, t1, t2, tot = row
                    collab_by_group[str(int(g_idx))] = {
                        "tier3": t1,
                        "tier5": t2,
                        "totalRolled": tot,
                    }
                unit_stats = {}
                for uid, ust in sd.get("units", {}).items():
                    unit_stats[uid] = {
                        "count": ust.get("count", 0),
                        "place": ust.get("place"),
                        "top4": ust.get("top4"),
                        "won": ust.get("won"),
                        "topItems": [
                            zh_items.get(it, it) for it in ust.get("topItems", [])[:5]
                        ],
                    }
                fresh = {
                    "syncedAt": dt.datetime.now().isoformat(timespec="seconds"),
                    "totalEntries": sd.get("totalEntries", 0),
                    "lastUpdated": sd.get("lastUpdated"),
                    "collabStatsByGroup": collab_by_group,
                    "unitStats": unit_stats,
                }
                SHARED_DATA_DIR.mkdir(parents=True, exist_ok=True)
                TACTICS_CACHE_FILE.write_text(
                    json.dumps(fresh, ensure_ascii=False, indent=2), encoding="utf-8"
                )
                return fresh
        except Exception as exc:
            if TACTICS_CACHE_FILE.exists():
                cached = json.loads(TACTICS_CACHE_FILE.read_text(encoding="utf-8"))
                cached["refreshWarning"] = f"实时同步受阻，当前展示本地缓存（{exc}）"
                return cached
            return {"syncedAt": None, "error": str(exc), "collabStatsByGroup": {}, "unitStats": {}}

    return {"syncedAt": None, "collabStatsByGroup": {}, "unitStats": {}}


def load_lindo_s19_articles() -> list[dict]:
    if not LINDO_CACHE_FILE.exists():
        return []
    try:
        feed = json.loads(LINDO_CACHE_FILE.read_text(encoding="utf-8"))
        articles = feed.get("articles", [])
        return [
            {
                "id": a.get("id"),
                "title": a.get("title"),
                "lineupName": a.get("lineupName"),
                "tierBadge": a.get("tierBadge"),
                "publishedDate": a.get("publishedDate"),
                "digest": a.get("digest"),
                "unlocks": a.get("unlocks", []),
                "equipments": a.get("equipments", []),
                "augments": a.get("augments", []),
                "jccCodes": a.get("jccCodes", []),
            }
            for a in articles
            if a.get("season") == "S19"
        ]
    except Exception:
        return []


def check_chronicle_online() -> bool:
    url = f"http://127.0.0.1:{CHRONICLE_PORT}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=0.4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("app") == "life-os-auto-chess-s19"
    except Exception:
        return False


class Collab17Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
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
                    "app": "life-os-collab17-s19",
                    "sharedChronicle": str(CHRONICLE_FILE.relative_to(ROOT_DIR)),
                    "sharedMarkdown": MARKDOWN_FILE.name,
                    "chronicleAppRunning": check_chronicle_online(),
                    "chronicleUrl": f"http://127.0.0.1:{CHRONICLE_PORT}",
                }
            )
            return

        if path == "/api/bootstrap":
            with IO_LOCK:
                chronicle = load_chronicle_state()
                practice = load_practice_meta()
                tactics = load_tactics_stats(force_refresh=False)
                lindo_s19 = load_lindo_s19_articles()
            self._send_json(
                {
                    "ok": True,
                    "chronicle": chronicle,
                    "practice": practice,
                    "tactics": tactics,
                    "lindoS19": lindo_s19,
                    "chronicleAppRunning": check_chronicle_online(),
                    "chronicleUrl": f"http://127.0.0.1:{CHRONICLE_PORT}",
                }
            )
            return

        if path == "/api/tactics":
            qs = parse_qs(parsed.query)
            force = qs.get("refresh", ["0"])[0] == "1"
            with IO_LOCK:
                tactics = load_tactics_stats(force_refresh=force)
            self._send_json({"ok": True, "tactics": tactics})
            return

        # 静态资源服务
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
            "/api/record-practice",
            "/api/delete-practice",
            "/api/session",
            "/api/insight",
        ):
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        try:
            incoming = json.loads(raw)
            if not isinstance(incoming, dict):
                raise ValueError("Payload must be a JSON object")
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, HTTPStatus.BAD_REQUEST)
            return

        if parsed.path == "/api/session":
            with IO_LOCK:
                meta = load_practice_meta()
                if isinstance(incoming.get("activeSession"), dict):
                    meta["activeSession"].update(incoming["activeSession"])
                if isinstance(incoming.get("bookmarks"), list):
                    meta["bookmarks"] = incoming["bookmarks"]
                saved_meta = save_practice_meta(meta)
            self._send_json({"ok": True, "practice": saved_meta})
            return

        if parsed.path == "/api/insight":
            title = (incoming.get("title") or "").strip()
            content = (incoming.get("content") or "").strip()
            if not title or not content:
                self._send_json(
                    {"ok": False, "error": "标题与内容不能为空"}, HTTPStatus.BAD_REQUEST
                )
                return
            with IO_LOCK:
                state = load_chronicle_state()
                new_insight = {
                    "id": f"c17-insight-{int(dt.datetime.now().timestamp() * 1000)}",
                    "category": "craft",
                    "title": title,
                    "content": content,
                    "createdAt": dt.datetime.now().strftime("%Y-%m-%d"),
                    "pinned": False,
                }
                state.setdefault("insights", []).insert(0, new_insight)
                saved_state = save_chronicle_state(state)
            self._send_json({"ok": True, "chronicle": saved_state})
            return

        if parsed.path == "/api/delete-practice":
            entry_id = incoming.get("id")
            with IO_LOCK:
                state = load_chronicle_state()
                state["entries"] = [
                    e for e in state.get("entries", []) if e.get("id") != entry_id
                ]
                saved_state = save_chronicle_state(state)
                meta = load_practice_meta()
                meta.get("recordsByEntryId", {}).pop(str(entry_id), None)
                saved_meta = save_practice_meta(meta)
            self._send_json(
                {"ok": True, "chronicle": saved_state, "practice": saved_meta}
            )
            return

        # /api/record-practice: 原子合并写入 ../data/chronicle.json + ../弈事手札_S19.md + ../data/collab17_practice.json
        entry = incoming.get("entry")
        collab_detail = incoming.get("collabDetail")
        if not isinstance(entry, dict):
            self._send_json(
                {"ok": False, "error": "Missing entry object"}, HTTPStatus.BAD_REQUEST
            )
            return

        with IO_LOCK:
            state = load_chronicle_state()
            entry_id = entry.get("id") or (
                f"s19-{int(dt.datetime.now().timestamp() * 1000)}-c17"
            )
            entry["id"] = entry_id

            existing_entries = state.get("entries", [])
            replaced = False
            for i, e in enumerate(existing_entries):
                if e.get("id") == entry_id:
                    existing_entries[i] = entry
                    replaced = True
                    break
            if not replaced:
                existing_entries.insert(0, entry)
            state["entries"] = existing_entries

            # 同步更新共享 profile 段位、胜点与「合奏十七」常用阵容芯片
            profile = state.setdefault("profile", {})
            mode = entry.get("mode") or "排位"
            profile["defaultMode"] = mode
            tier_snap = (entry.get("tierSnapshot") or "").strip()
            explicit_lp = incoming.get("explicitCurrentLp")
            if mode == "排位" and tier_snap:
                profile["currentTier"] = tier_snap
                if explicit_lp is not None and explicit_lp != "":
                    try:
                        profile["currentLp"] = max(0, int(explicit_lp))
                    except ValueError:
                        pass
                else:
                    lp_delta = entry.get("lpDelta")
                    if lp_delta is not None and lp_delta != "" and not replaced:
                        try:
                            profile["currentLp"] = max(
                                0, int(profile.get("currentLp") or 0) + int(lp_delta)
                            )
                        except ValueError:
                            pass

            custom_lineups = profile.setdefault("customLineups", [])
            lineup_name = (entry.get("lineup") or "合奏十七").strip()
            if lineup_name and lineup_name not in custom_lineups:
                custom_lineups.insert(0, lineup_name)

            saved_state = save_chronicle_state(state)

            meta = load_practice_meta()
            if isinstance(collab_detail, dict):
                meta.setdefault("recordsByEntryId", {})[entry_id] = collab_detail
            saved_meta = save_practice_meta(meta)

        self._send_json(
            {"ok": True, "chronicle": saved_state, "practice": saved_meta}
        )


def is_already_running(port: int) -> bool:
    url = f"http://127.0.0.1:{port}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=0.8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("app") == "life-os-collab17-s19"
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser(
        description="合奏十七 · 演武堂 (Life OS Auto Chess S19)"
    )
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="本地监听端口")
    parser.add_argument(
        "--no-browser", action="store_true", help="启动时不自动打开浏览器"
    )
    args = parser.parse_args()

    with IO_LOCK:
        load_chronicle_state()
        load_practice_meta()

    url = f"http://127.0.0.1:{args.port}"
    if is_already_running(args.port):
        print(f"「合奏十七 · 演武堂」已在运行中：{url}")
        if not args.no_browser:
            webbrowser.open(url)
        return

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Collab17Handler)
    print("──────────────────────────────────────────────────")
    print("  LIFE OS · AUTO CHESS  ｜  合奏十七 · 演武堂 (S19)")
    print(f"  演武地址：{url}")
    print(f"  互通卷宗：{CHRONICLE_FILE.relative_to(ROOT_DIR)}")
    print(f"  同步手札：{MARKDOWN_FILE.name}")
    print(f"  枰间留痕：http://127.0.0.1:{CHRONICLE_PORT}（支持双端并开实时互通）")
    print("  提示：保持此窗口开启即可自动落盘；按 Ctrl+C 结束服务。")
    print("──────────────────────────────────────────────────")

    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n演武暂歇，手札已同步落盘。")
        server.server_close()


if __name__ == "__main__":
    main()
