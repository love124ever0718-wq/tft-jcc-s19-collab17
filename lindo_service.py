#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
林小北Lindo 公众号内容捕捉与「金铲铲 / 双端适用」智能解析器 (v2)

核心机制说明：
1. 多源自动捕捉：
   - 支持用户接入实时公众号 RSS / WeWe-RSS 订阅源（零延迟同步当日刚发推文）；
   - 支持本机网络下尝试读取专栏实时镜像页（jintiankansha.me）；
   - 内置公开结构化归档接口（jinchanchan.fun，每日北京时间 04:00 定时入库前一日推文）。
2. 今日推文 / 批量阵容码速导：
   - 支持直接粘贴微信分享短链 `https://mp.weixin.qq.com/s/...` 尝试免登录直读正文（若遇微信环境验证拦截则诚实告知，绝不强行绕过验证）；
   - 支持在微信内全选复制整篇合集推文或后台回复的一整批阵容码，一次性自动拆解为多张独立 S19 阵容卡，并智能将铲铲阵容码自动补齐挂载到已有的同名 S19 攻略卡上。
3. 严格端别过滤：
   - 自动拒收「云顶专属」推文，彻底剥离 `01/02...TFTSet...` 云顶代码。
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import json
import re
import subprocess
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Optional
from urllib.parse import urlencode

LINDO_BIZ = "MzIzNDM2MDI4Ng=="
ORIGIN_API_URL = "https://jinchanchan.fun/api/origin-articles"
MIRROR_COLUMN_URL = "http://m.jintiankansha.me/column/e2Hx874saH?type=recent"

# 云顶之弈 (TFT PC) 阵容码特征（彻底剔除）
TFT_CODE_RE = re.compile(
    r"(?:0[12][0-9a-fA-F]{20,}(?:TFTSet\d+|None)|TFTSet\d+)", re.IGNORECASE
)

# 金铲铲之战阵容码特征
JCC_NAMED_CODE_RE = re.compile(
    r"(?:【阵容码】\s*)?#([^#\n]{1,48})#([A-Za-z0-9+/=_-]{20,})"
)
JCC_HASH2_CODE_RE = re.compile(
    r"【阵容码】\s*##([^#\n]{1,48})##([A-Za-z0-9+/=_-]{16,})"
)
JCC_STAR_CODE_RE = re.compile(r"(【阵容码】\*+[A-Za-z0-9+/=_-]{16,}\*+[^\n`]*)")
JCC_RAW_B64_RE = re.compile(r"\b((?:MjE5|H4sI)[A-Za-z0-9+/=]{20,})\b")

WECHAT_URL_RE = re.compile(r"https?://mp\.weixin\.qq\.com/s[^\s<>\"'`]+")


def normalize_wechat_markdown(text: str) -> str:
    """修复微信推文转 Markdown 时的特殊转义与方括号残留"""
    if not text:
        return ""
    s = html_lib.unescape(text).replace("\r\n", "\n").replace("\xa0", " ")
    # 修复 [#林小北](javascript:;) -> #林小北
    s = re.sub(r"\[#([^\]]+)\]\(javascript:;?\)", r"#\1", s)
    # 修复阵容码井号两侧残留的方括号，如 #林小北-卢穿盗宗[#MjE5... 或 #林小北]-xxx#
    s = re.sub(r"[\[\]]+#", "#", s)
    s = re.sub(r"#[\[\]]+", "#", s)
    return s


def html_to_clean_markdown(raw_html: str) -> str:
    """将微信公众号 #js_content 或 RSS HTML 正文转换为结构清晰的行文本"""
    if not raw_html:
        return ""
    s = raw_html
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", s, flags=re.S | re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"<h1[^>]*>(.*?)</h1>", r"\n# \1\n", s, flags=re.S | re.I)
    s = re.sub(r"<h2[^>]*>(.*?)</h2>", r"\n## \1\n", s, flags=re.S | re.I)
    s = re.sub(r"<h3[^>]*>(.*?)</h3>", r"\n### \1\n", s, flags=re.S | re.I)
    s = re.sub(r"<li[^>]*>(.*?)</li>", r"\n- \1\n", s, flags=re.S | re.I)
    s = re.sub(r"<(strong|b)[^>]*>(.*?)</\1>", r"**\2**", s, flags=re.S | re.I)
    s = re.sub(r"</(p|div|section|tr|blockquote)>", "\n", s, flags=re.I)
    s = re.sub(r"<td[^>]*>(.*?)</td>", r" \1 |", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = normalize_wechat_markdown(s)
    lines = [ln.strip() for ln in s.split("\n")]
    compact: list[str] = []
    for ln in lines:
        if not ln:
            if compact and compact[-1] != "":
                compact.append("")
            continue
        compact.append(ln)
    return "\n".join(compact).strip()


def classify_client_scope(title: str, content: str) -> str:
    """
    区分推文端别归属：
    - 'tft_only': 云顶专属（不接收）
    - 'jcc_only': 金铲铲专属
    - 'dual': 双端适用
    """
    t = (title or "").strip()
    c = (content or "")[:600]

    has_jcc_in_title = any(k in t for k in ("铲", "金铲铲"))
    has_tft_in_title = any(k in t for k in ("云顶", "美测", "PBE"))

    if has_tft_in_title and not has_jcc_in_title:
        return "tft_only"
    if has_jcc_in_title and not has_tft_in_title:
        return "jcc_only"
    if has_jcc_in_title and has_tft_in_title:
        return "dual"

    if re.search(
        r"仅(?:限|适)?云顶|云顶专属|铲铲(?:当前版本)?(?:表现不佳|不推荐|暂未上线此机制)",
        content or "",
    ):
        if not re.search(r"铲铲阵容码", content or ""):
            return "tft_only"

    if re.search(r"本文是金铲铲|铲铲模式下成型后强度极高|金铲铲S19", c):
        return "jcc_only"

    return "dual"


def detect_season_tag(title: str, content: str, game_version: str = "") -> str:
    t = title or ""
    c = (content or "")[:500]

    m = re.search(r"S(19|18|17|16|15|10|9|8)\b", t, re.IGNORECASE)
    if m:
        return f"S{m.group(1)}"

    m_ver = re.search(r"[铲\-](\d{2})\.\d+", t)
    if m_ver:
        return f"S{m_ver.group(1)}"

    if "棱彩音乐盛典" in c or "S19" in c:
        return "S19"
    if "英雄联盟传奇" in c or "大橘大利" in c or "S16" in c:
        return "S16"
    if "S18" in c:
        return "S18"
    if "S19" in (game_version or ""):
        return "S19"
    return "其他"


def extract_jcc_codes(text: str, default_label: str = "") -> list[dict]:
    """仅提取金铲铲可用的阵容码，彻底忽略一切云顶代码"""
    cleaned = normalize_wechat_markdown(text)
    results: list[dict] = []
    seen_payloads: set[str] = set()

    for m in JCC_NAMED_CODE_RE.finditer(cleaned):
        raw_name = re.sub(r"[\[\]]+", "", m.group(1)).strip()
        payload = m.group(2).strip()
        if TFT_CODE_RE.search(payload) or payload in seen_payloads:
            continue
        seen_payloads.add(payload)
        label = (
            re.sub(r"^(?:林小北|阿北|小北)[\-—_·\s]*", "", raw_name).strip()
            or default_label
            or "推荐构筑"
        )
        full_code = f"【阵容码】#{raw_name}#{payload}"
        results.append({"label": label, "code": full_code})

    for m in JCC_HASH2_CODE_RE.finditer(cleaned):
        raw_name = re.sub(r"[\[\]]+", "", m.group(1)).strip()
        payload = m.group(2).strip()
        if payload in seen_payloads:
            continue
        seen_payloads.add(payload)
        full_code = f"【阵容码】##{raw_name}##{payload}"
        results.append(
            {"label": raw_name or default_label or "推荐构筑", "code": full_code}
        )

    for m in JCC_STAR_CODE_RE.finditer(cleaned):
        code_str = m.group(1).strip()
        if code_str not in seen_payloads:
            seen_payloads.add(code_str)
            results.append({"label": default_label or "推荐构筑", "code": code_str})

    for m in JCC_RAW_B64_RE.finditer(cleaned):
        payload = m.group(1).strip()
        if payload in seen_payloads:
            continue
        seen_payloads.add(payload)
        label = default_label or "金铲铲阵容码"
        full_code = f"【阵容码】#林小北-{label}#{payload}" if default_label else payload
        results.append({"label": label, "code": full_code})

    return results


def strip_tft_lines(text: str) -> tuple[str, bool]:
    """剥离正文中的云顶阵容码与纯云顶说明行"""
    cleaned = normalize_wechat_markdown(text)
    had_tft_code = bool(TFT_CODE_RE.search(cleaned))

    out_lines: list[str] = []
    for line in cleaned.split("\n"):
        stripped = line.strip()
        if TFT_CODE_RE.search(stripped):
            had_tft_code = True
            continue
        if re.match(r"^[-*\s]*云顶(?:之弈)?阵容码[:：]?\s*$", stripped):
            had_tft_code = True
            continue
        if stripped.startswith("|"):
            for bad in ("内容缺失", "原文未提供", "内容未提供", "无具体说明", "待补充"):
                line = line.replace(bad, "")
            out_lines.append(line)
            continue
        if any(
            bad in stripped
            for bad in ("内容缺失", "原文未提供", "内容未提供", "待补充")
        ):
            continue
        out_lines.append(line)

    result = "\n".join(out_lines)
    result = re.sub(r"\n##\s*阵容代码\s*$", "", result.strip())
    result = re.sub(r"\n{3,}", "\n\n", result).strip()
    return result, had_tft_code


def extract_lineup_name(title: str) -> str:
    m = re.search(r"「([^」]{2,22})」", title or "")
    if m:
        return m.group(1).strip()
    cleaned = re.sub(r"^【[^】]+】\s*", "", title or "")
    cleaned = re.sub(r"一图流[、·\s]*阵容码|阵容攻略|一图流", "", cleaned).strip()
    return cleaned or "推荐构筑"


def extract_tier_badge(title: str, content: str) -> str:
    head = f"{title}\n{(content or '')[:450]}"
    for pat, badge in [
        (r"\bT0\b", "T0 强推"),
        (r"T1靠前", "T1 靠前"),
        (r"\bT1\b", "T1 主流"),
        (r"必练|必玩", "开服必练"),
        (r"新手", "易上手"),
        (r"九五", "后期上限"),
    ]:
        if re.search(pat, head, re.IGNORECASE):
            return badge
    return ""


def extract_summary_points(clean_md: str) -> dict:
    lines = clean_md.split("\n")

    digest = ""
    unlocks: list[str] = []
    equipments: list[dict] = []
    augments: list[str] = []
    sub_lineups: list[dict] = []

    for line in lines:
        s = line.strip()
        if any(
            k in s
            for k in ("阵容核心思路和特点", "简要说明教程的核心内容", "本文是金铲铲", "阵容解读")
        ):
            val = re.sub(r"^[-*]\s*\**[^：:*]+\**[:：]\s*", "", s)
            val = re.sub(r"^[-*]\s*", "", val).replace("**", "").strip()
            if val:
                digest = val
                break

    if not digest:
        for line in lines:
            s = line.strip()
            if s.startswith("- ") and len(s) > 12 and "阵容码" not in s:
                digest = re.sub(r"^-\s*\**[^：:*]+\**[:：]\s*", "", s)
                digest = digest.lstrip("- ").replace("**", "").strip()
                break

    for line in lines:
        s = line.strip()
        if "解锁" not in s or not s.startswith(("-", "*")) or len(s) >= 150:
            continue
        item = re.sub(r"^[-*]\s*", "", s).replace("**", "").strip()
        if item.endswith((":", "：")):
            continue
        if any(
            skip in item
            for skip in ("阵容核心思路", "简要说明教程", "预期学习效果", "本套阵容被认为")
        ):
            continue
        item = re.sub(r"^(?:主线必做任务|支线随缘任务|核心任务)[:：]\s*", "", item)
        if item and item not in unlocks:
            unlocks.append(item)

    in_table = False
    for line in lines:
        s = line.strip()
        if s.startswith("|") and "英雄" in s and "装备" in s:
            in_table = True
            continue
        if in_table:
            if not s.startswith("|"):
                in_table = False
                continue
            if re.match(r"^\|\s*:?-", s):
                continue
            cols = [c.replace("**", "").strip() for c in s.strip("|").split("|")]
            if len(cols) >= 3 and cols[0] and cols[0] != "其他":
                hero = cols[0]
                role = cols[1] if len(cols) > 1 else ""
                items = cols[2] if len(cols) > 2 else ""
                alt = cols[3] if len(cols) > 3 else ""
                equip_str = items or alt
                if equip_str:
                    equipments.append(
                        {"hero": hero, "role": role, "items": equip_str}
                    )

    if not equipments:
        in_equip_bullets = False
        for line in lines:
            s = line.strip()
            if any(k in s for k in ("装备推荐", "光装推荐", "核心装备", "出装")):
                in_equip_bullets = True
                continue
            if in_equip_bullets:
                if s.startswith("#") or any(
                    k in s for k in ("转职选择", "装备分配", "站位", "运营")
                ):
                    in_equip_bullets = False
                    continue
                m_eq = re.match(
                    r"^[-*]\s*\**([^：:*]{1,10})\**\s*[:：]\s*(.+)$", s
                )
                if m_eq:
                    hero = m_eq.group(1).strip()
                    items = m_eq.group(2).replace("**", "").rstrip("。").strip()
                    if hero and items:
                        equipments.append({"hero": hero, "role": "", "items": items})

    in_aug = False
    for line in lines:
        s = line.strip()
        if s.startswith("##") and ("符文" in s or "转职" in s):
            in_aug = True
            continue
        if in_aug and s.startswith("##"):
            in_aug = False
        if in_aug and s.startswith(("-", "*")):
            txt = re.sub(r"^[-*]\s*", "", s).replace("**", "").strip()
            if txt and len(augments) < 4:
                augments.append(txt)

    # 多阵容合集子项识别（支持 ### 1、xxx 或 1、xxx 或 【阵容一】xxx）
    current_sub: Optional[dict] = None
    for line in lines:
        s = line.strip()
        m_sub = re.match(
            r"^(?:#{2,4}\s*)?(?:第?[一二三四五六七八九十\d]+[、.．套]\s*)(.+)$", s
        )
        if m_sub and len(m_sub.group(1)) <= 28 and "阶段" not in m_sub.group(1):
            if current_sub:
                sub_lineups.append(current_sub)
            current_sub = {
                "name": m_sub.group(1).replace("**", "").strip(),
                "desc": "",
                "code": "",
            }
            continue
        if current_sub is not None:
            if s.startswith("## ") and "阵容详解" not in s:
                sub_lineups.append(current_sub)
                current_sub = None
                continue
            codes_here = extract_jcc_codes(s, default_label=current_sub["name"])
            if codes_here and not current_sub["code"]:
                current_sub["code"] = codes_here[0]["code"]
            elif (
                len(s) > 6
                and "阵容码" not in s
                and not s.startswith("#")
                and not current_sub["desc"]
            ):
                desc = re.sub(r"^[-*]\s*\**[^：:*]+\**[:：]\s*", "", s)
                current_sub["desc"] = desc.lstrip("-* ").replace("**", "").strip()[:120]

    if current_sub:
        sub_lineups.append(current_sub)

    return {
        "digest": digest[:180],
        "unlocks": unlocks[:4],
        "equipments": equipments[:4],
        "augments": augments[:4],
        "subLineups": sub_lineups,
    }


def parse_raw_article(item: dict) -> Optional[dict]:
    title = (item.get("title") or "").strip()
    raw_content = item.get("content") or ""
    if not title or not raw_content:
        return None

    scope = classify_client_scope(title, raw_content)
    if scope == "tft_only":
        return None

    season = detect_season_tag(title, raw_content, item.get("game_version") or "")
    lineup_name = extract_lineup_name(title)
    clean_md, had_tft_code = strip_tft_lines(raw_content)
    jcc_codes = extract_jcc_codes(raw_content, default_label=lineup_name)
    tier_badge = extract_tier_badge(title, raw_content)
    summary = extract_summary_points(clean_md)

    pub_raw = item.get("publish_time") or ""
    pub_date = pub_raw[:10] if len(pub_raw) >= 10 else dt.date.today().isoformat()

    is_collection = (
        len(summary["subLineups"]) >= 3
        or "阵容推荐" in title
        or "更新" in title
        or "合集" in title
    )

    return {
        "id": item.get("id") or f"lindo-{hash(title + pub_date) & 0xFFFFFFFF:08x}",
        "title": title,
        "lineupName": lineup_name,
        "season": season,
        "clientScope": scope,
        "clientLabel": "金铲铲专属" if scope == "jcc_only" else "双端适用",
        "tierBadge": tier_badge,
        "isCollection": is_collection,
        "publishedAt": pub_raw,
        "publishedDate": pub_date,
        "originalUrl": item.get("original_url") or "",
        "coverImage": item.get("cover_image") or "",
        "jccCodes": jcc_codes,
        "omittedTftCode": had_tft_code and len(jcc_codes) == 0,
        "digest": summary["digest"],
        "unlocks": summary["unlocks"],
        "equipments": summary["equipments"],
        "augments": summary["augments"],
        "subLineups": summary["subLineups"],
        "cleanMarkdown": clean_md,
        "sourceChannel": item.get("source_channel") or "archive",
    }


# ==================== 阵容名称模糊归一与自动挂码 ====================

def normalize_lineup_key(name: str) -> str:
    s = (name or "").strip().lower()
    s = s.replace("金克斯", "金克丝").replace("阿萝拉", "萝拉").replace("古典烬", "古典乐烬")
    s = re.sub(r"(?:林小北|阿北|小北|s19|铲铲|金铲铲|阵容|体系|一图流|推荐|构筑|[\s\-_·【】「」()（）])", "", s)
    return s


def match_code_to_article(code_label: str, article_lineup: str) -> bool:
    k1 = normalize_lineup_key(code_label)
    k2 = normalize_lineup_key(article_lineup)
    if not k1 or not k2 or len(k1) < 2 or len(k2) < 2:
        return False
    if k1 == k2 or k1 in k2 or k2 in k1:
        return True
    return False


def apply_backfilled_codes(articles: list[dict], backfilled_map: dict) -> int:
    """将已捕获的金铲铲阵容码自动补齐挂载到同名的 S19 双端攻略卡上"""
    if not backfilled_map:
        return 0
    matched_count = 0
    for art in articles:
        if art.get("season") != "S19":
            continue
        existing_codes = {c["code"] for c in (art.get("jccCodes") or [])}
        for label, code_obj in backfilled_map.items():
            if match_code_to_article(label, art.get("lineupName") or ""):
                if code_obj["code"] not in existing_codes:
                    art.setdefault("jccCodes", []).append(code_obj)
                    existing_codes.add(code_obj["code"])
                    art["omittedTftCode"] = False
                    matched_count += 1
    return matched_count


# ==================== 渠道一：自定义实时 RSS / WeWe-RSS 解析 ====================

def parse_rss_datetime(raw_date: str) -> str:
    if not raw_date:
        return dt.datetime.now().isoformat(timespec="seconds")
    try:
        d = parsedate_to_datetime(raw_date)
        return d.isoformat(timespec="seconds")
    except Exception:
        return raw_date[:19]


def fetch_custom_rss_articles(rss_url: str) -> list[dict]:
    """拉取并解析用户配置的 WeWe-RSS / RSSHub / JSON Feed 实时公众号订阅源"""
    if not rss_url or not rss_url.startswith(("http://", "https://")):
        return []

    res = subprocess.run(
        ["/usr/bin/curl", "-sSL", "-f", "-m", "10", rss_url],
        capture_output=True,
        text=True,
        check=True,
    )
    raw = res.stdout.strip()
    if not raw:
        return []

    items_out: list[dict] = []

    # JSON Feed (如 WeWe-RSS .json 接口)
    if raw.startswith("{"):
        data = json.loads(raw)
        for entry in data.get("items") or []:
            title = entry.get("title") or ""
            html_body = entry.get("content_html") or entry.get("content_text") or ""
            md = html_to_clean_markdown(html_body)
            pub = entry.get("date_published") or entry.get("date_modified") or ""
            parsed = parse_raw_article(
                {
                    "id": f"rss-{entry.get('id') or hash(title) & 0xFFFFFFFF:08x}",
                    "title": title,
                    "content": md,
                    "publish_time": pub,
                    "original_url": entry.get("url") or "",
                    "game_version": "S19",
                    "source_channel": "rss",
                }
            )
            if parsed:
                items_out.append(parsed)
        return items_out

    # XML RSS 2.0 / Atom
    root = ET.fromstring(raw)
    ns = {"content": "http://purl.org/rss/1.0/modules/content/", "atom": "http://www.w3.org/2005/Atom"}

    # RSS 2.0 <item>
    for item in root.findall(".//item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        pub = parse_rss_datetime((item.findtext("pubDate") or "").strip())
        encoded = item.findtext("content:encoded", namespaces=ns)
        desc = encoded or item.findtext("description") or ""
        md = html_to_clean_markdown(desc)
        parsed = parse_raw_article(
            {
                "id": f"rss-{hash(link or title) & 0xFFFFFFFF:08x}",
                "title": title,
                "content": md,
                "publish_time": pub,
                "original_url": link,
                "game_version": "S19",
                "source_channel": "rss",
            }
        )
        if parsed:
            items_out.append(parsed)

    # Atom <entry>
    if not items_out:
        for entry in root.findall(".//atom:entry", namespaces=ns) + root.findall(".//entry"):
            title_el = entry.find("atom:title", ns) if entry.find("atom:title", ns) is not None else entry.find("title")
            title = (title_el.text if title_el is not None else "") or ""
            link_el = entry.find("atom:link", ns) if entry.find("atom:link", ns) is not None else entry.find("link")
            link = link_el.attrib.get("href", "") if link_el is not None else ""
            pub_el = entry.find("atom:published", ns) or entry.find("atom:updated", ns) or entry.find("published") or entry.find("updated")
            pub = (pub_el.text if pub_el is not None else "") or dt.datetime.now().isoformat(timespec="seconds")
            content_el = entry.find("atom:content", ns) or entry.find("content") or entry.find("atom:summary", ns) or entry.find("summary")
            body = (content_el.text if content_el is not None else "") or ""
            md = html_to_clean_markdown(body)
            parsed = parse_raw_article(
                {
                    "id": f"rss-{hash(link or title) & 0xFFFFFFFF:08x}",
                    "title": title.strip(),
                    "content": md,
                    "publish_time": pub.strip(),
                    "original_url": link.strip(),
                    "game_version": "S19",
                    "source_channel": "rss",
                }
            )
            if parsed:
                items_out.append(parsed)

    return items_out


# ==================== 渠道二：专栏镜像页本机快速补抓 ====================

def try_fetch_mirror_column(existing_titles: set[str]) -> list[dict]:
    """在本机网络通畅时尝试读取专栏镜像最新条目（遇网络不通或拦截立即静默返回）"""
    try:
        res = subprocess.run(
            ["/usr/bin/curl", "-sSL", "-m", "4", MIRROR_COLUMN_URL],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0 or not res.stdout or len(res.stdout) < 500:
            return []
        html = res.stdout
        if "验证码" in html or "captcha" in html.lower():
            return []

        found: list[dict] = []
        for m in re.finditer(
            r'href="((?:https?://[^"]+)?/t/[A-Za-z0-9]+)"[^>]*>\s*([^<]{4,80})\s*<',
            html,
        ):
            href, title = m.group(1).strip(), html_lib.unescape(m.group(2)).strip()
            if title in existing_titles or len(found) >= 5:
                continue
            if href.startswith("/"):
                href = "http://m.jintiankansha.me" + href
            art_res = subprocess.run(
                ["/usr/bin/curl", "-sSL", "-m", "4", href],
                capture_output=True,
                text=True,
            )
            if art_res.returncode != 0 or not art_res.stdout:
                continue
            md = html_to_clean_markdown(art_res.stdout)
            parsed = parse_raw_article(
                {
                    "id": f"mirror-{hash(href) & 0xFFFFFFFF:08x}",
                    "title": title,
                    "content": md,
                    "publish_time": dt.datetime.now().isoformat(timespec="seconds"),
                    "original_url": href,
                    "game_version": "S19",
                    "source_channel": "mirror",
                }
            )
            if parsed:
                found.append(parsed)
                existing_titles.add(title)
        return found
    except Exception:
        return []


# ==================== 渠道三：微信分享短链直读 & 批量智能拆解 ====================

def fetch_wechat_article_url(url: str) -> dict:
    """
    尝试直接读取用户粘贴的 `https://mp.weixin.qq.com/s/...` 分享链接。
    若微信公众平台返回「环境异常」安全验证拦截页，绝不强行绕过，如实返回 gated=True。
    """
    try:
        res = subprocess.run(
            ["/usr/bin/curl", "-sSL", "-m", "10", url],
            capture_output=True,
            text=True,
        )
        html = res.stdout or ""
        if not html:
            return {"ok": False, "gated": False, "error": "未能读取到页面响应"}

        if (
            "环境异常" in html
            or "完成验证后即可继续访问" in html
            or "wappoc_appmsgcaptcha" in html
        ):
            return {
                "ok": False,
                "gated": True,
                "error": "微信公众平台对该链接开启了免登录环境验证拦截。请在微信窗口内打开该文，按 ⌘A 全选复制正文粘贴至下方，即可一秒拆解全部阵容与代码。",
            }

        m_title = re.search(
            r'property="og:title"\s+content="([^"]+)"', html
        ) or re.search(r'var\s+msg_title\s*=\s*["\']([^"\']+)["\']', html)
        title = html_lib.unescape(m_title.group(1)).strip() if m_title else "微信推文摘录"

        m_ct = re.search(r'var\s+ct\s*=\s*"(\d{10})"', html)
        pub_iso = (
            dt.datetime.fromtimestamp(int(m_ct.group(1))).isoformat(timespec="seconds")
            if m_ct
            else dt.datetime.now().isoformat(timespec="seconds")
        )

        m_body = re.search(
            r'id="js_content"[^>]*>(.*?)</div>\s*(?:<script|<div class="ct_mpda)',
            html,
            re.S,
        )
        body_html = m_body.group(1) if m_body else html
        md = html_to_clean_markdown(body_html)
        return {
            "ok": True,
            "title": title,
            "publishedAt": pub_iso,
            "originalUrl": url,
            "markdown": md,
        }
    except Exception as exc:
        return {"ok": False, "gated": False, "error": str(exc)}


def split_batch_text_into_entries(
    raw_text: str, custom_title: str = "", original_url: str = "", published_at: str = ""
) -> tuple[list[dict], dict]:
    """
    智能拆解粘贴内容：
    - 若包含多套 `#林小北-阵容名#...` 代码或多段编号阵容，自动拆分为多张独立 S19 阵容卡片，方便逐一检阅与复制；
    - 同时返回提取到的 {label: code_obj} 字典，供自动回填已有 S19 攻略卡。
    """
    cleaned = normalize_wechat_markdown(raw_text)
    now_iso = published_at or dt.datetime.now().isoformat(timespec="seconds")
    all_codes = extract_jcc_codes(cleaned, default_label=extract_lineup_name(custom_title))
    code_map = {c["label"]: c for c in all_codes if c.get("label")}

    # 检查是否是纯批量代码列表或多段落合集（>= 2 个不同金铲铲阵容码）
    if len(all_codes) >= 2 and not custom_title:
        # 按代码或段落切分为独立卡片，每套阵容一目了然
        entries: list[dict] = []
        lines = [ln for ln in cleaned.split("\n") if not TFT_CODE_RE.search(ln)]

        # 为每个阵容码搜集其紧邻上下文说明（前 6 行至当前码行）
        code_positions: list[tuple[int, dict]] = []
        for idx, ln in enumerate(lines):
            found = extract_jcc_codes(ln)
            for fc in found:
                code_positions.append((idx, fc))

        if len(code_positions) >= 2:
            prev_line = 0
            for pos_i, (line_idx, fc) in enumerate(code_positions):
                chunk_lines = lines[prev_line : line_idx + 1]
                prev_line = line_idx + 1
                chunk_md = "\n".join(chunk_lines).strip()
                label = fc["label"]
                season = detect_season_tag(label, chunk_md, "S19")
                if season == "其他":
                    season = "S19"
                summary = extract_summary_points(chunk_md)
                # 从 chunk_lines 提取非标题非代码的简评作为 digest
                desc_candidates = [
                    re.sub(r"^[-*#\d、.．\s]+", "", l).replace("**", "").strip()
                    for l in chunk_lines[:-1]
                    if l.strip()
                    and "阵容码" not in l
                    and len(l.strip()) > 4
                    and l.strip() != label
                ]
                digest = summary["digest"] or (
                    "；".join(desc_candidates[-2:]) if desc_candidates else "今日金铲铲强势推荐构筑，可直接复制阵容码导入。"
                )

                entries.append(
                    {
                        "id": f"manual-{int(dt.datetime.now().timestamp() * 1000)}-{pos_i}",
                        "title": f"【铲{season}】「{label}」阵容与代码",
                        "lineupName": label,
                        "season": season,
                        "clientScope": "jcc_only",
                        "clientLabel": "今日速导 · 铲铲",
                        "tierBadge": extract_tier_badge(label, chunk_md),
                        "isCollection": False,
                        "publishedAt": now_iso,
                        "publishedDate": now_iso[:10],
                        "originalUrl": original_url,
                        "coverImage": "",
                        "jccCodes": [fc],
                        "omittedTftCode": False,
                        "digest": digest[:180],
                        "unlocks": summary["unlocks"],
                        "equipments": summary["equipments"],
                        "augments": summary["augments"],
                        "subLineups": [],
                        "cleanMarkdown": chunk_md,
                        "isManual": True,
                    }
                )
            return entries, code_map

    # 单篇推文或指定了合集标题
    first_line = cleaned.split("\n", 1)[0].lstrip("# ").strip()
    title = (custom_title or first_line or "今日摘录阵容").strip()[:64]
    scope = classify_client_scope(title, cleaned)
    if scope == "tft_only":
        scope = "dual"

    season = detect_season_tag(title, cleaned, "S19")
    if season == "其他":
        season = "S19"

    lineup_name = extract_lineup_name(title)
    clean_md, had_tft_code = strip_tft_lines(cleaned)
    jcc_codes = extract_jcc_codes(cleaned, default_label=lineup_name)
    summary = extract_summary_points(clean_md)

    single = {
        "id": f"manual-{int(dt.datetime.now().timestamp() * 1000)}",
        "title": title,
        "lineupName": lineup_name,
        "season": season,
        "clientScope": "jcc_only" if jcc_codes else scope,
        "clientLabel": "今日速导 · 铲铲" if jcc_codes else "今日摘录 · 双端",
        "tierBadge": extract_tier_badge(title, cleaned),
        "isCollection": len(summary["subLineups"]) >= 3,
        "publishedAt": now_iso,
        "publishedDate": now_iso[:10],
        "originalUrl": original_url,
        "coverImage": "",
        "jccCodes": jcc_codes,
        "omittedTftCode": had_tft_code and len(jcc_codes) == 0,
        "digest": summary["digest"] or clean_md[:150].replace("\n", " "),
        "unlocks": summary["unlocks"],
        "equipments": summary["equipments"],
        "augments": summary["augments"],
        "subLineups": summary["subLineups"],
        "cleanMarkdown": clean_md,
        "isManual": True,
    }
    return [single], code_map


def ingest_smart_input(
    cache_file: Path, raw_input: str, custom_title: str = ""
) -> dict:
    """
    统一处理用户的快速导入（支持粘贴微信短链接、单篇全文、多阵容合集或纯阵容码串）
    """
    feed = load_or_sync_cache(cache_file, force_refresh=False)
    text = (raw_input or "").strip()
    urls = WECHAT_URL_RE.findall(text)

    # 若输入主要是 1~N 条 mp.weixin.qq.com/s/... 链接
    non_url_residue = WECHAT_URL_RE.sub("", text).strip()
    gated_messages: list[str] = []
    added_entries: list[dict] = []
    combined_code_map: dict = dict(feed.get("backfilledCodes") or {})

    if urls and len(non_url_residue) < 30:
        for u in urls[:6]:
            fetched = fetch_wechat_article_url(u)
            if not fetched.get("ok"):
                gated_messages.append(fetched.get("error") or "链接读取受限")
                continue
            entries, cmap = split_batch_text_into_entries(
                fetched["markdown"],
                custom_title=custom_title or fetched["title"],
                original_url=u,
                published_at=fetched["publishedAt"],
            )
            added_entries.extend(entries)
            combined_code_map.update(cmap)

        if not added_entries and gated_messages:
            return {
                "ok": False,
                "gated": True,
                "error": gated_messages[0],
                "feed": feed,
            }
    else:
        entries, cmap = split_batch_text_into_entries(text, custom_title=custom_title)
        added_entries.extend(entries)
        combined_code_map.update(cmap)

    feed["backfilledCodes"] = combined_code_map
    existing_articles = feed.get("articles") or []
    backfilled_count = apply_backfilled_codes(existing_articles, combined_code_map)

    # 插入新增卡片在最前
    feed["articles"] = added_entries + existing_articles
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    cache_file.write_text(
        json.dumps(feed, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return {
        "ok": True,
        "addedCount": len(added_entries),
        "backfilledCount": backfilled_count,
        "feed": feed,
    }


# ==================== 主同步编排 ====================

def fetch_remote_lindo_articles(
    max_pages: int = 2, per_page: int = 45, custom_rss_url: str = ""
) -> dict:
    raw_lindo_items: list[dict] = []
    skipped_tft_count = 0

    for page in range(1, max_pages + 1):
        qs = urlencode({"page": page, "limit": per_page})
        url = f"{ORIGIN_API_URL}?{qs}"
        res = subprocess.run(
            ["/usr/bin/curl", "-sS", "-f", "-m", "12", url],
            capture_output=True,
            text=True,
            check=True,
        )
        payload = json.loads(res.stdout)
        rows = (payload.get("data") or {}).get("data") or []
        for row in rows:
            orig_url = row.get("original_url") or ""
            author = row.get("author") or ""
            if LINDO_BIZ in orig_url or "林小北" in author or "Lindo" in author:
                raw_lindo_items.append(row)

    parsed_articles: list[dict] = []
    seen_ids: set[str] = set()
    seen_titles: set[str] = set()
    latest_archive_date = ""

    for item in raw_lindo_items:
        item_id = item.get("id") or item.get("title")
        if item_id in seen_ids:
            continue
        seen_ids.add(item_id)

        scope = classify_client_scope(
            item.get("title") or "", item.get("content") or ""
        )
        if scope == "tft_only":
            skipped_tft_count += 1
            continue

        parsed = parse_raw_article(item)
        if parsed:
            parsed_articles.append(parsed)
            seen_titles.add(parsed["title"])
            if parsed["publishedDate"] > latest_archive_date:
                latest_archive_date = parsed["publishedDate"]

    # 若配置了自定义实时 RSS / WeWe-RSS，优先拉取合并当日实时推文
    rss_status = ""
    if custom_rss_url:
        try:
            rss_items = fetch_custom_rss_articles(custom_rss_url)
            for r_art in rss_items:
                if r_art["title"] not in seen_titles:
                    parsed_articles.append(r_art)
                    seen_titles.add(r_art["title"])
            rss_status = f"实时 RSS 已同步（{len(rss_items)} 篇）"
        except Exception as exc:
            rss_status = f"实时 RSS 连接未就绪：{exc}"

    # 尝试本机镜像站补齐当日新文
    mirror_items = try_fetch_mirror_column(seen_titles)
    parsed_articles.extend(mirror_items)

    parsed_articles.sort(key=lambda x: x.get("publishedAt") or "", reverse=True)

    return {
        "syncedAt": dt.datetime.now().isoformat(timespec="seconds"),
        "sourceAccount": "林小北Lindo（微信公众号）",
        "latestArchiveDate": latest_archive_date,
        "customRssUrl": custom_rss_url,
        "rssStatus": rss_status,
        "totalFetched": len(raw_lindo_items),
        "skippedTftOnly": skipped_tft_count,
        "articles": parsed_articles,
    }


def load_or_sync_cache(
    cache_file: Path, force_refresh: bool = False, custom_rss_url: Optional[str] = None
) -> dict:
    existing_manuals: list[dict] = []
    backfilled_codes: dict = {}
    saved_rss_url = ""
    cached: Optional[dict] = None

    if cache_file.exists():
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            existing_manuals = [
                a for a in cached.get("articles", []) if a.get("isManual")
            ]
            backfilled_codes = cached.get("backfilledCodes") or {}
            saved_rss_url = cached.get("customRssUrl") or ""
        except Exception:
            cached = None

    effective_rss = custom_rss_url if custom_rss_url is not None else saved_rss_url

    should_sync = force_refresh or cached is None
    if not should_sync and cached:
        synced_at = cached.get("syncedAt")
        if synced_at:
            try:
                age = dt.datetime.now() - dt.datetime.fromisoformat(synced_at)
                if age.total_seconds() > 7200:
                    should_sync = True
            except Exception:
                should_sync = True

    if not should_sync and cached and custom_rss_url is None:
        return cached

    try:
        fresh = fetch_remote_lindo_articles(
            max_pages=2, per_page=45, custom_rss_url=effective_rss
        )
        fresh["backfilledCodes"] = backfilled_codes
        apply_backfilled_codes(fresh["articles"], backfilled_codes)

        fresh_ids = {a["id"] for a in fresh["articles"]}
        merged = [m for m in existing_manuals if m["id"] not in fresh_ids] + fresh[
            "articles"
        ]
        fresh["articles"] = merged

        cache_file.parent.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(
            json.dumps(fresh, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        return fresh
    except Exception as exc:
        if cached:
            cached["syncError"] = str(exc)
            return cached
        return {
            "syncedAt": None,
            "sourceAccount": "林小北Lindo（微信公众号）",
            "latestArchiveDate": "",
            "customRssUrl": effective_rss,
            "totalFetched": 0,
            "skippedTftOnly": 0,
            "backfilledCodes": backfilled_codes,
            "syncError": str(exc),
            "articles": existing_manuals,
        }
