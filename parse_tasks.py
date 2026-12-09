# -*- coding: utf-8 -*-
from pathlib import Path
import re
import json

RAW = Path(__file__).parent / "raw"
OUT = Path(__file__).parent / "data"
OUT.mkdir(exist_ok=True)

FILE_MAP = {
    "ege1.txt": 1,
    "ege2.txt": 2,
    "ege3.txt": 3,
    "ege4.txt": 4,
    "ege5.txt": 5,
    "ege6.txt": 6,
    "ege6py.txt": 6,
    "ege7.txt": 7,
    "ege7-2.txt": 7,
    "ege7-v.txt": 7,
    "ege8.txt": 8,
    "ege9.txt": 9,
    "ege9-2.txt": 9,
    "ege10.txt": 10,
    "ege11.txt": 11,
    "ege12.txt": 12,
    "ege13.txt": 13,
    "ege14.txt": 14,
    "ege15.txt": 15,
    "ege16.txt": 16,
    "ege17.txt": 17,
    "ege18.txt": 18,
    "ege22.txt": 22,
    "ege23.txt": 23,
}

SOURCE_LABEL = {
    "ege6py.txt": "Python",
    "ege7-2.txt": "доп. набор",
    "ege7-v.txt": "видео",
    "ege9-2.txt": "доп. набор",
}

START_PHRASES = (
    "Для ",
    "По ",
    "На ",
    "Все ",
    "Скольк",
    "Укажит",
    "Определ",
    "Дан ",
    "Даны ",
    "Дана ",
    "Ниже ",
    "В файле",
    "Введен",
    "Алгоритм",
    "Система",
    "Элемент",
    "Логичес",
    "Исполнит",
    "Робот",
    "Черепаш",
    "Вася ",
    "Петя ",
    "Маша ",
    "Игорь",
    "Миша",
    "Имеется",
    "Требуется",
    "Рассматривается",
    "Известно",
    "Таблица",
    "Функция",
    "Программа",
    "Строка",
    "Цепочка",
    "Граф",
    "Документ",
    "В некотором",
    "В информационной",
    "В языке",
    "В системе",
    "В автоматической",
    "Какое ",
    "Каков",
    "Какая ",
    "Чему ",
    "Сколько ",
    "Найдите ",
    "Напишите ",
    "Постройте ",
    "Вычислите ",
    "Составьте ",
)

YEAR_RE = re.compile(r"^\((?:Досрочный\s+)?(?:ЕГЭ|Демо|Статград)[^)]{0,60}\)")
YEAR_SPLIT = re.compile(r"(?=\((?:Досрочный\s+)?(?:ЕГЭ|Демо|Статград)[^)]{0,60}\))")
START_SPLIT = re.compile(
    r"(?<=[\?\.\n])\s+(?=(?:" + "|".join(re.escape(p) for p in START_PHRASES) + r"))"
)
START_SPLIT2 = re.compile(
    r"(?<=\n)(?=(?:" + "|".join(re.escape(p) for p in START_PHRASES) + r"))"
)

CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
IMG_RE = re.compile(r"\x01.?\x15?")

THEMES_FALLBACK = {
    19: "Обработка целочисленных данных. Сортировка",
    20: "Анализ программы с циклами и ветвлениями",
    21: "Анализ программы. Игровые стратегии",
}


def clean(s: str) -> str:
    s = CONTROL_RE.sub("", s)
    s = IMG_RE.sub("[рисунок]", s)
    s = s.replace("\xa0", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def parse_header(text: str):
    text = text.lstrip("\ufeff")
    m = re.search(
        r"(\d+)\s*\(([^)]+)\)\s*Тема:\s*(.+?)(?:\n|Что проверяется)",
        text,
    )
    if not m:
        return None, None, None
    return int(m.group(1)), m.group(2).strip(), m.group(3).strip().rstrip(".")


def extract_theory(text: str) -> str:
    m = re.search(r"Что нужно знать:\s*(.+?)(?:Пример задания|Ещё пример)", text, re.S)
    if not m:
        return ""
    theory = clean(m.group(1))
    if len(theory) > 2500:
        theory = theory[:2500].rsplit(" ", 1)[0] + "…"
    return theory


def extract_examples(text: str):
    bank_idx = text.find("Задачи для тренировки")
    head = text if bank_idx < 0 else text[:bank_idx]
    parts = re.split(r"(?:Ещё\s+)?пример задания\s*:?\s*", head, flags=re.I)
    examples = []
    for part in parts[1:]:
        part = clean(part)
        if len(part) < 40:
            continue
        ans = None
        am = re.search(r"Ответ:\s*(.+?)(?:\.|$)", part)
        if am:
            ans = clean(am.group(1))[:200]
        statement = part
        sm = re.search(r"\n?Решение\s*:", part)
        if sm:
            statement = part[: sm.start()].strip()
        idm = re.match(r"(Р-[\w\-]+(?:\s*\([^)]+\))?)", statement)
        code = idm.group(1) if idm else None
        if len(statement) > 40:
            examples.append(
                {
                    "kind": "example",
                    "code": code,
                    "text": statement[:4000],
                    "answer": ans,
                }
            )
    return examples


def split_practice(bank: str):
    bank = re.sub(r"^Задачи для тренировки\x02?:\s*", "", bank.strip())
    bank = clean(bank)
    chunks = YEAR_SPLIT.split(bank)
    tasks = []
    for ch in chunks:
        ch = ch.strip()
        if not ch:
            continue
        if YEAR_RE.match(ch):
            if len(ch) > 40:
                tasks.append(ch)
            continue
        parts = START_SPLIT2.split(ch)
        if len(parts) <= 2:
            parts = START_SPLIT.split(ch)
        for p in parts:
            p = p.strip()
            if len(p) > 50:
                tasks.append(p)
    out, seen = [], set()
    for t in tasks:
        key = re.sub(r"\s+", " ", t[:120].lower())
        if key in seen:
            continue
        seen.add(key)
        out.append(t)
    return out


def build():
    by_num = {
        n: {
            "number": n,
            "title": f"Задание {n}",
            "level": "",
            "theme": "",
            "theory": "",
            "sources": [],
            "tasks": [],
        }
        for n in range(1, 24)
    }

    for fname, num in FILE_MAP.items():
        path = RAW / fname
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        _pnum, level, theme = parse_header(text)
        label = SOURCE_LABEL.get(fname, "основной")
        entry = by_num[num]
        if theme and (not entry["theme"] or label == "основной"):
            entry["theme"] = theme
        if level and (not entry["level"] or label == "основной"):
            entry["level"] = level
        if not entry["theory"]:
            entry["theory"] = extract_theory(text)
        entry["sources"].append({"file": fname, "label": label})

        examples = extract_examples(text)
        bank_idx = text.find("Задачи для тренировки")
        practice = split_practice(text[bank_idx:]) if bank_idx >= 0 else []

        safe_label = re.sub(r"[^\w\-]+", "-", label)
        for i, ex in enumerate(examples, 1):
            entry["tasks"].append(
                {
                    "id": f"{num}-ex-{safe_label}-{i}",
                    "number": num,
                    "source": label,
                    "kind": "example",
                    "code": ex.get("code"),
                    "title": ex.get("code") or f"Пример {i}",
                    "text": ex["text"],
                    "answer": ex.get("answer"),
                }
            )
        for i, pr in enumerate(practice, 1):
            ym = YEAR_RE.match(pr)
            code = ym.group(0) if ym else None
            title = code.strip("()") if code else f"№{i}"
            entry["tasks"].append(
                {
                    "id": f"{num}-pr-{safe_label}-{i}",
                    "number": num,
                    "source": label,
                    "kind": "practice",
                    "code": code,
                    "title": title,
                    "text": pr[:5000],
                    "answer": None,
                }
            )

    for n, th in THEMES_FALLBACK.items():
        by_num[n]["theme"] = th
        by_num[n]["level"] = "материалы появятся позже"

    catalog = []
    for n in range(1, 24):
        e = by_num[n]
        catalog.append(
            {
                "number": n,
                "theme": e["theme"] or f"Задание {n}",
                "level": e["level"],
                "count": len(e["tasks"]),
                "examples": sum(1 for t in e["tasks"] if t["kind"] == "example"),
                "practice": sum(1 for t in e["tasks"] if t["kind"] == "practice"),
                "available": len(e["tasks"]) > 0,
            }
        )
        (OUT / f"task-{n}.json").write_text(
            json.dumps(e, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        theme_preview = (e["theme"] or "")[:50]
        print(f"Task {n}: {len(e['tasks'])} items | {theme_preview}")

    payload = {
        "title": "Банк заданий ЕГЭ по информатике",
        "school": "ГБОУ Школа № 947",
        "project": "ИТ-класс в московской школе",
        "numbers": catalog,
        "total": sum(c["count"] for c in catalog),
    }
    (OUT / "catalog.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print("TOTAL", payload["total"])


if __name__ == "__main__":
    build()
