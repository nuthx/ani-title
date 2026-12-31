"""Shared helpers for the current release dataset."""
import re
import unicodedata
from collections import Counter, defaultdict

from to_bio import read_jsonl


def read(path):
    return read_jsonl(path) if path.exists() else []


def key(text):
    text = unicodedata.normalize('NFKC', text).casefold()
    text = re.sub(r'\b(?:[a-f0-9]{8}|\d{3,4}p|\d+x\d+|[xh]\.?26[45]|hevc|flac|aac)\b', ' ', text)
    text = re.sub(r'(?<= - )\d{1,4}(?:v\d)?\b|\be\d{2,3}\b|(?<=\[)\d{2,3}(?=\])', ' ', text)
    return re.sub(r'\W+', '', text)


def norm(title):
    return unicodedata.normalize('NFKC', title['value']).casefold()


def conflicting(rows):
    langs = defaultdict(set)
    for row in rows:
        for title in row['titles']:
            langs[norm(title)].add(title['lang'])
    return {k: sorted(v) for k, v in langs.items() if len(v) > 1}


def pack(titles):
    return [[t['lang'], t['value']] for t in titles]


def signature(titles):
    return tuple(sorted((t['lang'], t['value']) for t in titles))


def names(row):
    return {key(t['value']) for t in row['titles']} - {''}


def aliases(row):
    keys = names(row)
    for title in row['titles']:
        value = unicodedata.normalize('NFKC', title['value']).casefold()
        value = re.sub(r'[\s._-]+(?:s\d{1,2}|season[ ._-]*\d+|\d+(?:st|nd|rd|th) season)$', '', value)
        keys.add(''.join(c for c in value if c.isalnum()))
    return keys - {''}


def union(rows):
    return set().union(*(aliases(row) for row in rows))


def ordered(row):
    return dict(row, titles=sorted(row['titles'], key=lambda t: t.get('start', row['text'].index(t['value']))))


def validate(training, test):
    rows = training + test
    assert len(training) > 0 and len(test) == 1000
    assert not union(training) & union(test)
    assert not conflicting(rows)
    assert max(Counter(k for row in training for k in aliases(row)).values()) <= 4
    for field in ('id', 'text'):
        assert len({row[field] for row in rows}) == len(rows)
