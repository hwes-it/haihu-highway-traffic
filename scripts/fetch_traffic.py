#!/usr/bin/env python3
"""更新 data/traffic.json。

資料來源（免金鑰路徑）：
- 高速公路資訊網 1968services.tw（民間彙整，資料源自政府開放資料；
  其免責聲明允許標示來源後自由引用）。本腳本每 10 分鐘由 GitHub Actions
  執行一次，只抓 5 個頁面：國1、國3、國5（雪隧左右線）、壅塞排行、警廣。
  頁面與本專案均標示來源與原始連結。
- 國1/國3 分段車速、雪隧左右線、壅塞排行、路況事件會被更新；
  其餘道路（國2/3甲/4/6/8/10、台61 與快速公路）維持既有快照，
  並在 traffic.json 逐路保留 updatedAt，頁面會標示「快照」與時間，不假裝即時。

選用：若設定 GitHub Secrets TDX_CLIENT_ID / TDX_CLIENT_SECRET，
腳本會嘗試用 TDX 官方 API 更新更多路段（失敗不影響免金鑰路徑）。
金鑰只從環境變數讀取，絕不寫入 repo。
"""
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "traffic.json")
UA = "highway-traffic-pwa/1.0 (personal GitHub Pages project; updates every 10 min)"
TZ = timezone(timedelta(hours=8))


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read().decode("utf-8", "ignore")


def lines(page):
    t = re.sub(r"<script.*?</script>|<style.*?</style>", "", page, flags=re.S)
    t = html.unescape(re.sub(r"<[^>]+>", "\n", t))
    return [x.strip() for x in t.splitlines() if x.strip()]


def now_str():
    return datetime.now(TZ).strftime("%Y-%m-%d %H:%M:%S")


def update_freeway(data, key, url):
    """國1/國3：頁面 data-n/data-s 分段車速，前半南下、後半北上。"""
    page = fetch(url)
    pairs = re.findall(r'data-n="([^"]+)" data-s="(\d+)', page)
    m = re.search(r"車速更新於\s*([\d\- :]+)", page)
    road = next(r for r in data["roads"] if r["key"] == key)
    if not pairs:
        return 0
    half = len(pairs) // 2
    groups = [pairs[:half], pairs[half:]]
    changed = 0
    for direction, group in zip(road["directions"], groups):
        speeds = dict(group)
        for seg in direction["segments"]:
            if seg["name"] in speeds:
                seg["speed"] = int(speeds[seg["name"]])
                changed += 1
    if changed:
        road["updatedAt"] = (m.group(1).strip() if m else now_str())
        road["source"] = "高速公路資訊網 1968services.tw"
    return changed


def update_tunnels(data):
    page = fetch("https://www.1968services.tw/freeway/5")
    ls = lines(page)
    m = re.search(r"資料時間：([\d\- :]+)", page)
    tunnels = []
    i = 0
    while i < len(ls):
        # 隧道標題行之後接里程範圍，再接南下/左線/偵測器表/北上…
        if ls[i].endswith("隧道") and i + 1 < len(ls) and re.match(r"^[\d.]+–[\d.]+K$", ls[i + 1]):
            name, rng = ls[i], ls[i + 1]
            entry = {"name": name, "range": rng}
            j = i + 2
            for dir_key, label in (("south", "南下"), ("north", "北上")):
                if j < len(ls) and ls[j] == label:
                    j += 1
                    # 格式：左線 / 67 / km/h / 右線 / 82 / km/h / 里程 / 左線 / 右線
                    left = right = None
                    if ls[j:j+1] == ["左線"] and ls[j+1].isdigit():
                        left = int(ls[j+1]); j += 3
                    if ls[j:j+1] == ["右線"] and ls[j+1].isdigit():
                        right = int(ls[j+1]); j += 3
                    if ls[j:j+3] == ["里程", "左線", "右線"]:
                        j += 3
                    detectors = []
                    while j + 2 < len(ls) and re.match(r"^[\d.]+K$", ls[j]):
                        try:
                            detectors.append({"km": ls[j], "left": int(ls[j + 1]), "right": int(ls[j + 2])})
                        except ValueError:
                            break
                        j += 3
                    entry[dir_key] = {"left": left, "right": right, "detectors": detectors}
            if "south" in entry and "north" in entry:
                tunnels.append(entry)
            i = j
        else:
            i += 1
    if tunnels:
        data["tunnels"] = tunnels
        road = next((r for r in data["roads"] if r["key"] == "n5"), None)
        if road:
            road["updatedAt"] = m.group(1).strip() if m else now_str()
            road["source"] = "雪隧左右線：高速公路資訊網；國5分段為快照"
    return len(tunnels)


def update_jam(data):
    page = fetch("https://www.1968services.tw/jam")
    ls = lines(page)
    jam = []
    for i, x in enumerate(ls):
        # 排名列：序號 / 路段名 / 里程 / 方向 / 時速
        if x.isdigit() and i + 4 < len(ls) and "→" in ls[i + 1] and ls[i + 4].isdigit():
            jam.append({"name": ls[i + 1], "km": ls[i + 2],
                        "direction": ls[i + 3], "speed": int(ls[i + 4]), "route": ""})
    if jam:
        data["jam"] = jam
        # 同步更新對應路段車速（國2/3甲/4/5/6/8/10 也能因此部分更新）
        for item in jam:
            for road in data["roads"]:
                for direction in road["directions"]:
                    for seg in direction["segments"]:
                        if seg["name"] == item["name"]:
                            seg["speed"] = item["speed"]
                            item["route"] = road["name"]
    return len(jam)


def update_events(data):
    events = []
    for url, route in (("https://www.1968services.tw/freeway/1", "國道1號"),
                       ("https://www.1968services.tw/freeway/3", "國道3號")):
        ls = lines(fetch(url))
        for i, x in enumerate(ls):
            if re.match(r"^國道\d+號[南北]向[\d.]+km$", x) and i + 3 < len(ls):
                events.append({"type": ls[i - 1] if i else "事件", "location": x,
                               "detail": ls[i + 1], "ago": ls[i + 2],
                               "time": ls[i + 3], "route": route})
    if events:
        data["events"] = events[:12]
    return len(events)


def update_pbs(data):
    page = fetch("https://www.1968services.tw/pbs")
    ls = lines(page)
    out = []
    types = {"事故", "阻塞", "交通障礙", "交通管制", "道路施工", "其他"}
    for i, x in enumerate(ls):
        if x in types and i + 5 < len(ls) and "分鐘前" in ls[i + 2]:
            desc = ls[i + 4]
            if any(k in ls[i + 3] + desc for k in ("國道", "高速公路", "台61", "雪山隧道", "北宜")):
                out.append({"type": x, "date": "", "time": ls[i + 5],
                            "location": ls[i + 3], "description": desc,
                            "source": ls[i + 6] if i + 6 < len(ls) else "",
                            "cleared": "排除" in desc})
    if out:
        data["pbs"] = out[:15]
        data["pbsUpdated"] = now_str()[:16]
    return len(out)


def try_tdx(data):
    """選用 TDX 官方 API（需 GitHub Secrets）。失敗只印訊息，不中斷。"""
    cid, secret = os.environ.get("TDX_CLIENT_ID"), os.environ.get("TDX_CLIENT_SECRET")
    if not cid or not secret:
        print("TDX: 未設定金鑰，略過（免金鑰路徑照常）")
        return 0
    try:
        body = urllib.parse.urlencode({
            "grant_type": "client_credentials", "client_id": cid,
            "client_secret": secret}).encode()
        req = urllib.request.Request(
            "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token",
            data=body, headers={"User-Agent": UA})
        token = json.load(urllib.request.urlopen(req, timeout=25))["access_token"]
        changed = 0
        for net in ("Freeway", "Highway"):
            url = (f"https://tdx.transportdata.tw/api/basic/v2/Road/Traffic/Live/{net}"
                   "?$format=JSON")
            req = urllib.request.Request(url, headers={
                "User-Agent": UA, "Authorization": f"Bearer {token}"})
            payload = json.load(urllib.request.urlopen(req, timeout=60))
            lives = payload.get("LiveTraffics") or payload.get("SectionLives") or []
            by_name = {}
            for lv in lives:
                name = lv.get("SectionName") or ""
                speed = lv.get("TravelSpeed")
                if name and isinstance(speed, (int, float)) and 0 < speed < 200:
                    by_name[name.replace("－", "→").replace("-", "→").replace(" ", "")] = int(speed)
            for road in data["roads"]:
                hit = 0
                for direction in road["directions"]:
                    for seg in direction["segments"]:
                        key = seg["name"].replace(" ", "")
                        if key in by_name:
                            seg["speed"] = by_name[key]
                            hit += 1
                if hit:
                    road["updatedAt"] = now_str()
                    road["source"] = "TDX 運輸資料流通服務平臺"
                    changed += hit
        print(f"TDX: 更新 {changed} 個路段")
        return changed
    except Exception as e:  # noqa: BLE001
        print(f"TDX: 失敗（{e}），保留免金鑰結果")
        return 0


def main():
    with open(DATA, encoding="utf-8") as f:
        data = json.load(f)
    results = {}
    for name, fn in (
        ("n1", lambda: update_freeway(data, "n1", "https://www.1968services.tw/freeway/1")),
        ("n3", lambda: update_freeway(data, "n3", "https://www.1968services.tw/freeway/3")),
        ("tunnels", lambda: update_tunnels(data)),
        ("jam", lambda: update_jam(data)),
        ("events", lambda: update_events(data)),
        ("pbs", lambda: update_pbs(data)),
    ):
        try:
            results[name] = fn()
        except Exception as e:  # noqa: BLE001
            results[name] = f"失敗: {e}"
    results["tdx"] = try_tdx(data)
    print(results)
    if any(isinstance(v, int) and v > 0 for v in results.values()):
        data["generatedAt"] = now_str()
        data["dataTime"] = data["generatedAt"]
        data["sourceNote"] = (
            "國1/國3分段、雪隧左右線、壅塞與事件：高速公路資訊網 1968services.tw"
            "（彙整政府開放資料），每10分鐘更新；其餘道路為快照參考，逐路標示時間")
        with open(DATA, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        print("已寫入", DATA, data["generatedAt"])
        return 0
    print("全部來源失敗，保留舊檔不覆寫")
    return 1


if __name__ == "__main__":
    sys.exit(main())
