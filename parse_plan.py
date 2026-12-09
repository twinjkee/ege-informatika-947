# -*- coding: utf-8 -*-
"""Parse thematic plan DOCX text into structured JSON with EGE mapping."""
from pathlib import Path
import re
import json

RAW = Path(__file__).parent / "raw" / "thematic-plan.txt"
OUT = Path(__file__).parent / "data" / "thematic-plan.json"

SECTION_ORDER = [
    "Цифровая грамотность",
    "Теоретические основы информатики",
    "Алгоритмы и программирование",
    "Информационные технологии",
]

# Keyword → EGE numbers mapping for reinforcement links
EGE_MAP = [
    (r"граф|матриц[аы] смежности|информационн(ые|ая) модел", [1]),
    (r"таблиц[аы] истинности|логическ(ое|ие) выражен", [2, 15]),
    (r"баз[аы] данных|реляцион|запрос|SQL|SELECT", [3]),
    (r"условие Фано|неравномерн(ый|ые) код|декодирован", [4]),
    (r"двоичн(ая|ой) запис|алгоритм.*N\b|побит", [5]),
    (r"исполнител|робот|черепаш|кузнечик|Чертёжник", [6, 12]),
    (r"растров|глубин[аы] цвет|кодирован.*изображен|звук.*дискретиз", [7]),
    (r"комбинатор|слов[ао], составленн|перестановк", [8]),
    (r"электронн(ые|ых) таблиц|электронная таблица|формул", [9]),
    (r"текстов(ый|ого) документ|поиск слов|Word", [10]),
    (r"информационн(ый|ого) объ[её]м|UTF-8|UNICODE|ASCII", [11]),
    (r"IP-адрес|маск[аи] подсет|TCP/IP|доменн", [13]),
    (r"систем[аы] счисления|P-ичн|восьмеричн|шестнадцатеричн", [14]),
    (r"алгебр[аы] логики|СДНФ|СКНФ|логическ(ие|их) уравнен", [15]),
    (r"рекурс", [16]),
    (r"последовательн.*чисел|делимост|файл.*чисел", [17]),
    (r"динамическ.*программ|максимальн.*путь|минимальн.*стоимость", [18, 23]),
    (r"игров|стратег|выигрышн", [19, 20, 21]),
    (r"многопроцессор|параллельн|архитектур", [22]),
    (r"программирован|Python|цикл|ветвлен|массив|функци", [5, 12, 16, 17, 23]),
    (r"шифр|RSA|информационн(ая|ой) безопасност", [13, 4]),
    (r"модел|электронн.*таблиц", [1, 9, 18]),
]


def clean(s: str) -> str:
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", s)
    s = s.replace("\xa0", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{2,}", "\n", s)
    return s.strip()


def map_ege(text: str):
    nums = set()
    for pat, ege in EGE_MAP:
        if re.search(pat, text, re.I):
            nums.update(ege)
    return sorted(nums)[:6]


def split_topics(block: str):
    """Split narrative curriculum into topic paragraphs."""
    block = clean(block)
    # Remove footnote markers like "1 Курсивом..."
    block = re.sub(r"\d+\s*Курсивом выделен.*?аттестации по предмету\.", "", block)
    parts = re.split(r"(?<=\.)\s+(?=[А-ЯA-Z«])", block)
    topics = []
    for p in parts:
        p = clean(p)
        if len(p) < 40:
            continue
        if p.startswith("Курсивом"):
            continue
        topics.append(p)
    return topics


def extract_grade_sections(text: str, grade: int, start: int, end: int):
    chunk = text[start:end]
    result = []
    positions = []
    for name in SECTION_ORDER:
        idx = chunk.find(name)
        if idx >= 0:
            positions.append((idx, name))
    positions.sort()
    for i, (idx, name) in enumerate(positions):
        stop = positions[i + 1][0] if i + 1 < len(positions) else len(chunk)
        body = chunk[idx + len(name) : stop]
        topics = split_topics(body)
        for j, topic in enumerate(topics, 1):
            title = topic.split(".")[0].strip()
            if len(title) > 90:
                title = title[:87] + "…"
            result.append(
                {
                    "id": f"g{grade}-{len(result)+1}",
                    "grade": grade,
                    "section": name,
                    "order": j,
                    "title": title,
                    "text": topic[:900],
                    "ege": map_ege(topic),
                    "keywords": sorted(
                        set(
                            re.findall(
                                r"[А-Яа-яA-Za-z0-9\-]{5,}",
                                topic.lower(),
                            )
                        )
                    )[:12],
                }
            )
    return result


def build():
    text = RAW.read_text(encoding="utf-8").lstrip("\ufeff")
    # Narrative: first КЛАСС = 10, second = 11
    class_hits = [m.start() for m in re.finditer(r"КЛАСС", text)]
    g10_start = class_hits[0]
    g11_start = class_hits[1]
    # End narrative before hour tables (third КЛАСС near tables ~35823)
    table_start = class_hits[2] if len(class_hits) > 2 else len(text)

    topics = []
    topics.extend(extract_grade_sections(text, 10, g10_start, g11_start))
    topics.extend(extract_grade_sections(text, 11, g11_start, table_start))

    # Deduplicate near-identical titles within grade+section
    seen = set()
    unique = []
    for t in topics:
        key = (t["grade"], t["section"], t["title"][:60].lower())
        if key in seen:
            continue
        seen.add(key)
        unique.append(t)

    # Build flashcards for AI reinforcement
    cards = []
    for t in unique:
        q = f"Сформулируйте ключевую идею темы: «{t['title']}»"
        a = t["text"][:280]
        cards.append(
            {
                "id": f"card-{t['id']}",
                "topicId": t["id"],
                "grade": t["grade"],
                "section": t["section"],
                "prompt": q,
                "answer": a,
                "ege": t["ege"],
                "type": "recall",
            }
        )
        if t["ege"]:
            cards.append(
                {
                    "id": f"card-{t['id']}-ege",
                    "topicId": t["id"],
                    "grade": t["grade"],
                    "section": t["section"],
                    "prompt": f"Какие номера ЕГЭ связаны с темой «{t['title']}»?",
                    "answer": "ЕГЭ: " + ", ".join(map(str, t["ege"])),
                    "ege": t["ege"],
                    "type": "link",
                }
            )

    payload = {
        "title": "Тематический план · Информатика углублённый 10–11 (2026–2027)",
        "school": "ГБОУ Школа № 947",
        "project": "ИТ-класс в московской школе",
        "sections": SECTION_ORDER,
        "topics": unique,
        "cards": cards,
        "stats": {
            "topics": len(unique),
            "cards": len(cards),
            "grade10": sum(1 for t in unique if t["grade"] == 10),
            "grade11": sum(1 for t in unique if t["grade"] == 11),
        },
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload["stats"], ensure_ascii=False))
    print("sample topics:", [t["title"][:50] for t in unique[:5]])


if __name__ == "__main__":
    build()
