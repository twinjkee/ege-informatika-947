# -*- coding: utf-8 -*-
"""Download open mock/real variants from kompege.ru archive section."""
from pathlib import Path
import json
import re
import time
import html as htmlmod
from html.parser import HTMLParser
import httpx

ROOT = Path(__file__).parent
CATALOG = ROOT / "data" / "kompege-catalog.json"
OUT = ROOT / "data" / "kompege-open.json"
API = "https://kompege.ru/api/v1/variant/kim/{kim}"


class TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip = True
        if tag == "img":
            self.parts.append(" [рисунок] ")
        if tag in ("br", "p", "div", "li", "tr", "h1", "h2", "h3"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = False
        if tag in ("p", "div", "li", "tr"):
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)

    def text(self) -> str:
        s = htmlmod.unescape("".join(self.parts))
        s = re.sub(r"[ \t]+", " ", s)
        s = re.sub(r"\n{3,}", "\n\n", s)
        return s.strip()


def html_to_text(s: str) -> str:
    p = TextExtractor()
    try:
        p.feed(s or "")
        p.close()
    except Exception:
        return re.sub(r"<[^>]+>", " ", s or "")
    return p.text()[:5000]


def main():
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    items = catalog["items"]
    variants = []
    errors = []

    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; School947-IT-class/1.0; educational)",
        "Accept": "application/json",
        "Referer": "https://kompege.ru/archive",
    }

    with httpx.Client(timeout=40.0, headers=headers, follow_redirects=True) as client:
        for i, item in enumerate(items, 1):
            kim = item["kim"]
            url = API.format(kim=kim)
            print(f"[{i}/{len(items)}] {item['year']} · {item['title']} · {kim}")
            try:
                r = client.get(url)
                r.raise_for_status()
                data = r.json()
            except Exception as e:
                print("  ERR", e)
                errors.append({"kim": kim, "error": str(e)})
                time.sleep(0.4)
                continue

            tasks = []
            for t in data.get("tasks") or []:
                tasks.append(
                    {
                        "number": t.get("number"),
                        "taskId": t.get("taskId"),
                        "text": html_to_text(t.get("text") or ""),
                        "answer": t.get("key"),
                        "difficulty": t.get("difficulty"),
                        "files": t.get("files") or [],
                        "video": t.get("video"),
                    }
                )
            tasks.sort(key=lambda x: x.get("number") or 0)
            variants.append(
                {
                    "id": f"kompege-{kim}",
                    "kim": int(kim),
                    "year": item["year"],
                    "title": item["title"],
                    "description": data.get("description") or item["title"],
                    "group": data.get("group") or "Открытые пробники и реальные варианты",
                    "source": "kompege.ru",
                    "sourceUrl": f"https://kompege.ru/variant?kim={kim}",
                    "taskCount": len(tasks),
                    "tasks": tasks,
                }
            )
            time.sleep(0.25)

    payload = {
        "title": "Открытые пробники и реальные варианты",
        "source": "https://kompege.ru/archive",
        "note": "Варианты из раздела «Открытые пробники и реальные варианты» на kompege.ru. Рисунки заменены маркером [рисунок]; полный вид — по ссылке на источник.",
        "count": len(variants),
        "variants": variants,
        "errors": errors,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("wrote", OUT, "variants", len(variants), "errors", len(errors), "size", OUT.stat().st_size)


if __name__ == "__main__":
    main()
