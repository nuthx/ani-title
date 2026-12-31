"""Run inference or replay verification using self-contained model directories."""
import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path

import pycrfsuite

from dataset import read
from experiment import MODEL_IDS, decode
from features import features
from paths import DATASETS, EXPERIMENTS, MODELS
from to_bio import language


def load_model(model_dir):
    meta = json.loads((model_dir / 'meta.json').read_text())
    tagger = pycrfsuite.Tagger()
    tagger.open(str(model_dir / meta['files']['crf']))
    lang_model = None
    if 'language' in meta['files']:
        lang_model = json.loads((model_dir / meta['files']['language']).read_text())
    return {'meta': meta, 'tagger': tagger, 'language': lang_model}


def load_models(out=MODELS, names=None):
    selected = tuple(names) if names else MODEL_IDS
    return {name: load_model(out / name) for name in selected}


def classify(value, model):
    text = re.sub(r'\s\s+', ' ', value.lower())
    lo, hi = model['ngram_range']
    grams = Counter(text[i:i + n] for n in range(lo, hi + 1) for i in range(len(text) - n + 1))
    features_ = {
        idx: (1 + math.log(count)) * model['idf'][idx]
        for gram, count in grams.items()
        if (idx := model['vocabulary'].get(gram)) is not None
    }
    norm = math.sqrt(sum(value * value for value in features_.values()))
    scores = [
        bias + sum(weight[i] * value / norm for i, value in features_.items())
        for bias, weight in zip(model['bias'], model['weights'])
    ]
    return model['classes'][scores.index(max(scores))]


def infer_one(text, model, x=None):
    x = features(text) if x is None else x
    spans = decode(model['tagger'].tag(x))
    if model['language'] is not None:
        spans = [[a, b, classify(text[a:b], model['language'])] for a, b, _ in spans]
    return [[a, b, language(lang)] for a, b, lang in spans]


def infer(text, models):
    x = features(text)
    return {name: infer_one(text, model, x) for name, model in models.items()}


def normalize_predictions(predictions):
    return {key: [[a, b, language(lang)] for a, b, lang in spans] for key, spans in predictions.items()}


def group_titles(text, spans):
    result = {key: [] for key in ('latin', 'japanese', 'chinese', 'unknown')}
    for start, end, lang in spans:
        result[lang].append(text[start:end])
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('text', nargs='*')
    parser.add_argument('--model', choices=MODEL_IDS, help='Run a single model instead of all three')
    parser.add_argument('--grouped', action='store_true', help='Group titles by language')
    parser.add_argument('--model-dir', type=str, help='Directory containing joint/, crf-lr/, and crf-svm/')
    parser.add_argument('--pred-dir', type=str, help='Directory containing joint-full.json and two-stage-full.json')
    args = parser.parse_args()
    out = Path(args.model_dir) if args.model_dir else MODELS
    pred_dir = Path(args.pred_dir) if args.pred_dir else (out if args.model_dir else EXPERIMENTS)
    names = (args.model,) if args.model else MODEL_IDS
    models = load_models(out, names)
    if not args.text:
        two_stage, joint = [json.loads((pred_dir / f'{k}-full.json').read_text()) for k in ('two-stage', 'joint')]
        rows = read(DATASETS / 'test.jsonl')
        for r in rows:
            merged = normalize_predictions({**joint[r['id']], **two_stage[r['id']]})
            expected = {k: merged[k] for k in names}
            if infer(r['text'], models) != expected:
                raise ValueError(r['id'])
        print('Verified predictions', ','.join(names), len(rows))
    for text in args.text:
        result = infer(text, models)
        if args.grouped:
            print(json.dumps({k: group_titles(text, result[k]) for k in names}, ensure_ascii=False, indent=2))
            continue
        print(json.dumps({k: [[text[a:b], lang] for a, b, lang in result[k]] for k in names}, ensure_ascii=False, indent=2))
