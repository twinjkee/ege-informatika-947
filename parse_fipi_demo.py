# -*- coding: utf-8 -*-
"""Parse official FIPI EGE Informatics demo PDFs into site JSON."""
from pathlib import Path
import re
import json

ROOT = Path(__file__).parent
SRC = ROOT / "fipi-src"
OUT = ROOT / "data" / "fipi-demo.json"
STRUCT = ROOT / "data" / "ege-structure.json"

HEADER_RE = re.compile(
    r"Демонстрационный вариант ЕГЭ \d{4} г\.\s+ИНФОРМАТИКА, 11 класс\.\s+\d+\s*/\s*\d+",
    re.I,
)
COPY_RE = re.compile(r"©\s*\d{4}\s*Федеральная служба.*?(?=\n)", re.S)
ANSWER_BLANK_RE = re.compile(r"Ответ\s*:\s*_+\s*\.?", re.I)


def clean_text(s: str) -> str:
    s = HEADER_RE.sub("", s)
    s = COPY_RE.sub("", s)
    s = s.replace("\xa0", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def parse_answers(text: str) -> dict[int, str]:
    """Parse answer table from grading section."""
    idx = text.find("Система оценивания")
    if idx < 0:
        return {}
    block = text[idx:]
    answers: dict[int, str] = {}
    # lines like: "1 26" or "2 yxzw" or "17 622 174933"
    for m in re.finditer(r"(?m)^\s*(\d{1,2})\s+(.+?)\s*$", block):
        n = int(m.group(1))
        if n < 1 or n > 27:
            continue
        val = re.sub(r"\s+", " ", m.group(2)).strip()
        # skip headers
        if val.lower().startswith("правильный") or "пример" in val.lower():
            continue
        # for 14/25 with multiple examples keep first example answer chunk
        if n == 14 and " " in val:
            # "276296118 10 2029" -> first example
            parts = val.split()
            answers[n] = parts[0]
            continue
        if n == 25:
            # multi-line; take first two numbers of first example row if present
            answers[n] = "см. эталон в демоверсии (несколько примеров)"
            continue
        answers[n] = val
    # fix 25/26/27 from known end patterns if incomplete
    m26 = re.search(r"(?m)^\s*26\s+(\d+)\s+(\d+)", block)
    if m26:
        answers[26] = f"{m26.group(1)} {m26.group(2)}"
    m27 = re.search(r"(?m)^\s*27\s+(\d+)\s+(\d+)", block)
    if m27:
        answers[27] = f"{m27.group(1)} {m27.group(2)}"
    return answers


def split_tasks(text: str) -> dict[int, str]:
    """Split demo body into tasks 1..27 by answer blanks + following number."""
    # cut before grading
    cut = text.find("Система оценивания")
    body = text[:cut] if cut >= 0 else text

    # Find instruction end — start of task 1 roughly after "Инструкция"
    start_markers = [
        body.find("На рисунке"),
        body.find("Логическая функция"),
        body.find("В файле"),
    ]
    starts = [s for s in start_markers if s >= 0]
    if starts:
        body = body[min(starts) :]

    # Split by answer blank; number after blank labels previous task
    parts = ANSWER_BLANK_RE.split(body)
    # parts[0] is before first answer (task text), then after each blank maybe "\n4\n..."
    tasks: dict[int, str] = {}
    # Collect chunks: each chunk ends at blank; next chunk may start with task number
    chunks = []
    for i, part in enumerate(parts):
        chunks.append(part)

    # Pair: text_i answered by blank, then optional number at start of text_{i+1}
    pending_texts = []
    for i, part in enumerate(chunks):
        pending_texts.append(part)

    # Re-parse with regex finding blanks and nearby numbers
    # Pattern: TASKTEXT Ответ: ___ [optional number N]
    pieces = re.split(r"(Ответ\s*:\s*_+\s*\.?)", body, flags=re.I)
    # pieces: text0, blank, text1, blank, text2, ...
    collected = []
    i = 0
    while i < len(pieces):
        if i + 1 < len(pieces) and pieces[i + 1].lower().startswith("ответ"):
            collected.append(pieces[i])
            i += 2
        else:
            # leftover without blank (e.g. task 27)
            if pieces[i].strip():
                collected.append(pieces[i])
            i += 1

    # Assign numbers: look at start of NEXT collected chunk for leading number,
    # or end of current for trailing page number noise.
    numbered: list[tuple[int | None, str]] = []
    for idx, chunk in enumerate(collected):
        nxt = collected[idx + 1] if idx + 1 < len(collected) else ""
        # number right after blank often appears at beginning of next chunk
        m = re.match(r"\s*(\d{1,2})\b", nxt)
        num = int(m.group(1)) if m and 1 <= int(m.group(1)) <= 27 else None
        # also check end of current chunk for standalone number line
        m2 = re.search(r"(?m)^\s*(\d{1,2})\s*$", chunk)
        if num is None and m2 and 1 <= int(m2.group(1)) <= 27:
            num = int(m2.group(1))
            chunk = chunk[: m2.start()]
        numbered.append((num, chunk))

    # If first tasks missing numbers, assign sequentially from 1
    # Build map: prefer explicit numbers; fill gaps sequentially
    explicit = [(n, clean_text(t)) for n, t in numbered if clean_text(t)]
    # Remove leading number from text when it's the NEXT task's number mistakenly kept
    result: dict[int, str] = {}
    seq = 1
    for n, t in explicit:
        # strip leading page debris
        t = re.sub(r"(?m)^\s*\d{1,2}\s*$", "", t).strip()
        t = clean_text(t)
        # remove trailing lone numbers
        t = re.sub(r"(?m)\n\s*\d{1,2}\s*$", "", t).strip()
        if len(t) < 40:
            continue
        if n and n not in result and 1 <= n <= 27:
            result[n] = t
        else:
            while seq in result and seq <= 27:
                seq += 1
            if seq <= 27:
                result[seq] = t
                seq += 1

    # Fallback: if too few, try sequential split only
    if len(result) < 15:
        result = {}
        texts_only = [clean_text(t) for _, t in explicit if len(clean_text(t)) > 40]
        for i, t in enumerate(texts_only[:27], 1):
            result[i] = t

    return result


def load_titles() -> dict[int, str]:
    if not STRUCT.exists():
        return {}
    data = json.loads(STRUCT.read_text(encoding="utf-8"))
    return {n["number"]: n["title"] for n in data.get("numbers", [])}


def parse_year(year: int) -> dict:
    extract = SRC / str(year) / "demo_extract.txt"
    if not extract.exists():
        raise FileNotFoundError(extract)
    text = extract.read_text(encoding="utf-8")
    answers = parse_answers(text)
    tasks_map = split_tasks(text)
    titles = load_titles()

    # attach files if present
    files_dir = None
    for p in (SRC / str(year)).rglob("*"):
        if p.is_dir() and any(p.glob("demo_*")):
            files_dir = p
            break

    # Prefer publicly copied attachments under data/fipi-files/<year>
    public_dir = ROOT / "data" / "fipi-files" / str(year)
    file_map: dict[int, list[str]] = {}
    scan_dirs = [public_dir]
    if files_dir:
        scan_dirs.append(files_dir)
    for d in scan_dirs:
        if not d.exists():
            continue
        for f in d.iterdir():
            if not f.is_file():
                continue
            m = re.match(r"demo[_-]?(\d+)", f.name, re.I)
            if not m:
                continue
            n = int(m.group(1))
            # only list files that exist in public dir for links
            pub = public_dir / f.name
            if not pub.exists():
                # try case variants already in public_dir
                matches = [p.name for p in public_dir.glob("*") if p.name.lower() == f.name.lower()]
                if not matches:
                    continue
                name = matches[0]
            else:
                name = f.name
            file_map.setdefault(n, [])
            if name not in file_map[n]:
                file_map[n].append(name)

    tasks = []
    for n in range(1, 28):
        body = tasks_map.get(n, "")
        if not body:
            body = (
                f"Задание {n} демоверсии ЕГЭ {year} (ФИПИ). "
                "Полный текст с рисунками/таблицами — в официальном PDF демоверсии. "
                f"Тема: {titles.get(n, '')}."
            )
        ans = answers.get(n)
        tasks.append(
            {
                "id": f"fipi-{year}-{n}",
                "number": n,
                "year": year,
                "title": f"№ {n}. {titles.get(n, 'Задание')}",
                "theme": titles.get(n, f"Задание {n}"),
                "text": body[:6000],
                "answer": ans,
                "source": f"Официальная демоверсия ЕГЭ {year} · ФИПИ",
                "files": file_map.get(n, []),
                "note": "Рисунки и большие таблицы смотрите в PDF/файлах демоверсии ФИПИ.",
            }
        )
    return {
        "year": year,
        "title": f"Демоверсия ЕГЭ {year} по информатике (ФИПИ)",
        "sourceUrl": "https://fipi.ru/ege/demoversii-specifikacii-kodifikatory",
        "tasks": tasks,
        "count": len(tasks),
        "answered": sum(1 for t in tasks if t.get("answer")),
    }


def main():
    years = []
    for y in (2027, 2026):
        if (SRC / str(y) / "demo_extract.txt").exists():
            years.append(parse_year(y))
            print(f"{y}: tasks={years[-1]['count']} answered={years[-1]['answered']}")
            # preview lengths
            lens = [len(t["text"]) for t in years[-1]["tasks"]]
            print("  text lens min/med/max", min(lens), sorted(lens)[len(lens)//2], max(lens))
            print("  sample1:", years[-1]["tasks"][0]["text"][:120].replace("\n", " "))
            print("  sample4:", years[-1]["tasks"][3]["text"][:120].replace("\n", " "))

    payload = {
        "title": "Демо ФИПИ · ЕГЭ информатика",
        "description": "Официальные демонстрационные варианты ФИПИ. Структура номеров 1–27. Наш банк заданий сохранён отдельно.",
        "attribution": "© Федеральная служба по надзору в сфере образования и науки / ФИПИ. Демоверсии для ознакомления со структурой КИМ.",
        "years": years,
        "defaultYear": years[0]["year"] if years else None,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
