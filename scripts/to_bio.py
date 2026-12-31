"""Convert reviewed title spans to Unicode code point BIO labels."""
import json
import sys

LANGUAGES = {"japanese", "chinese", "latin", "unknown"}


def language(lang):
    """Read legacy annotations and model predictions using the current label set."""
    return "latin" if lang in ("romaji", "english") else lang


def normalize_label(obj):
    if "lang" in obj:
        obj["lang"] = language(obj["lang"])
    return obj


def read_jsonl(path):
    with path.open(encoding="utf-8") as source:
        return [json.loads(line, object_hook=normalize_label) for line in source]


def find_all(text, value):
    positions = []
    pos = text.find(value)
    while pos >= 0:
        positions.append(pos)
        pos = text.find(value, pos + 1)
    return positions


def convert(row):
    text = row["text"]
    tags = ["O"] * len(text)
    spans = []

    with_start = []
    without_start = []
    for title in row["titles"]:
        value, lang = title["value"], title["lang"]
        if not value or value != value.strip() or lang not in LANGUAGES:
            raise ValueError(f"标题或语言无效 {title!r}")
        if title.get("start") is not None:
            with_start.append(title)
        else:
            without_start.append(title)

    for title in with_start:
        value, lang, start = title["value"], title["lang"], title["start"]
        end = title.get("end")
        if end is None:
            end = start + len(value)
        if (
            not isinstance(start, int)
            or not isinstance(end, int)
            or start < 0
            or end != start + len(value)
            or text[start:end] != value
        ):
            raise ValueError(f"位置偏移无效 {title!r}")
        if any(tag != "O" for tag in tags[start:end]):
            raise ValueError(f"标题重叠 {value!r}")
        tags[start:end] = ["B-TITLE"] + ["I-TITLE"] * (len(value) - 1)
        spans.append(dict(start=start, end=end, lang=lang))

    for title in sorted(without_start, key=lambda t: len(t["value"]), reverse=True):
        value, lang = title["value"], title["lang"]
        matches = [
            pos for pos in find_all(text, value) if all(tag == "O" for tag in tags[pos : pos + len(value)])
        ]
        if len(matches) != 1:
            raise ValueError(f"无法唯一定位 {value!r}")
        start = matches[0]
        end = start + len(value)
        tags[start:end] = ["B-TITLE"] + ["I-TITLE"] * (len(value) - 1)
        spans.append(dict(start=start, end=end, lang=lang))

    return dict(id=row["id"], text=text, spans=sorted(spans, key=lambda s: s["start"]), tags=tags)


if __name__ == "__main__":
    seen = set()
    with open(sys.argv[1], encoding="utf-8") as source:
        for number, line in enumerate(source, 1):
            try:
                row = json.loads(line, object_hook=normalize_label)
                if row["id"] in seen:
                    raise ValueError(f"重复 ID {row['id']}")
                seen.add(row["id"])
                print(json.dumps(convert(row), ensure_ascii=False))
            except (KeyError, TypeError, ValueError, AttributeError) as error:
                sys.exit(f"第 {number} 行需要复核，{error}")
