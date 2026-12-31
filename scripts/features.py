import re

META = re.compile(
    r'(?i)\b(?:19\d\d|20\d\d|\d{3,4}[pi]|\d{3,4}x\d{3,4}|[xh]\.?26[45]|hevc|avc|'
    r'flac|aac|opus|bd(?:rip|mv)?|bluray|web(?:-dl)?|\d+bit|raws?|subs?|movie|'
    r'vostfr|multi|dual|audio|complete|[a-f0-9]{8})\b|(?<= - )\d{1,4}\b|E\d{2,3}\b')
BRACKETS = {'[':']','(':')','【':'】','（':'）'}


def shape(c):
    if 'ぁ' <= c <= 'ヿ':
        return 'kana'
    if '一' <= c <= '鿿':
        return 'han'
    if c.isdigit():
        return 'digit'
    if c.isupper():
        return 'upper'
    if c.isalpha():
        return 'letter'
    return c


def features(text):
    flags = ['plain'] * len(text)
    for match in META.finditer(text):
        flags[match.start():match.end()] = ['spec'] * len(match[0])
    stack, blocks, shapes = [], [], [shape(c) for c in text]
    for i,c in enumerate(text):
        if c in BRACKETS:
            stack.append((c,i))
        blocks.append(('prefix' if stack[-1][1]==0 else stack[-1][0]) if stack else 'out')
        if stack and c == BRACKETS[stack[-1][0]]:
            stack.pop()
    result = []
    for i,c in enumerate(text):
        f = ['bias','block='+blocks[i]]
        for d in range(-3,4):
            j = i+d
            if 0 <= j < len(text):
                f.extend([f's{d}={shapes[j]}',f'm{d}={flags[j]}'])
                if abs(d)<=1:
                    f.append(f'c{d}={text[j].lower()}')
            else:
                f.append(f'edge={d}')
        for j in (i-1,i):
            if 0<=j<len(text)-1:
                f.append(f'pair{j-i}={shapes[j]}/{shapes[j+1]}')
        result.append(f)
    return result


def extract(text,tags):
    spans = []
    start = None
    for i,tag in enumerate([*tags,'O']):
        if tag != 'I-TITLE' and start is not None:
            spans.append((start,i))
            start = None
        if tag != 'O' and start is None:
            start = i
    return [(a,b,text[a:b]) for a,b in spans]
