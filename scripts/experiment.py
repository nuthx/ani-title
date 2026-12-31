"""Three-way, alias-grouped out-of-fold and frozen holdout comparison."""
import argparse
import json
import shutil
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from time import monotonic

import pycrfsuite
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.svm import LinearSVC

from dataset import names, read
from features import features
from paths import DATASETS, EXPERIMENTS
from to_bio import convert

OUT = EXPERIMENTS

MODEL_IDS = ('joint', 'crf-lr', 'crf-svm')

MODEL_SPECS = {
    'joint': {
        'id': 'joint',
        'name': 'Joint CRF',
        'label': '联合 CRF',
        'description': '单阶段联合 BIO CRF，一步完成标题切分与语言识别',
        'type': 'joint-crf',
        'files': {'crf': 'model.crfsuite'},
    },
    'crf-lr': {
        'id': 'crf-lr',
        'name': 'CRF + Logistic Regression',
        'label': 'CRF + 逻辑回归',
        'description': '两阶段：CRF 切分标题边界，字符 TF-IDF + 逻辑回归识别语言',
        'type': 'two-stage-crf',
        'files': {'crf': 'boundary.crfsuite', 'language': 'language.json'},
    },
    'crf-svm': {
        'id': 'crf-svm',
        'name': 'CRF + Linear SVM',
        'label': 'CRF + 线性 SVM',
        'description': '两阶段：CRF 切分标题边界，字符 TF-IDF + 线性 SVM 识别语言',
        'type': 'two-stage-crf',
        'files': {'crf': 'boundary.crfsuite', 'language': 'language.json'},
    },
}


def write_meta(model_dir, model_id, metrics=None):
    meta = dict(MODEL_SPECS[model_id])
    if metrics is not None:
        meta['metrics'] = metrics
    (model_dir / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n')


def folds(rows):
    parent = list(range(len(rows)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    owner = {}
    for i, row in enumerate(rows):
        for name in sorted(names(row)):
            parent[root(i)] = root(owner.setdefault(name, i))
    groups = [root(i) for i in range(len(rows))]
    splitter = GroupKFold(n_splits=3, shuffle=True, random_state=42)
    for i, (a, b) in enumerate(splitter.split(rows, groups=groups)):
        left, right = [rows[j] for j in a], [rows[j] for j in b]
        if set.union(*(names(r) for r in left)) & set.union(*(names(r) for r in right)):
            raise ValueError('alias leakage')
        yield str(i), left, right


def fixed_folds(rows):
    path = OUT / 'folds.json'
    if not path.exists():
        yield from folds(rows)
        return
    plan = json.loads(path.read_text())
    ids = [i for k in ('0', '1', '2') for i in plan[k]]
    if sorted(ids) != sorted(r['id'] for r in rows):
        raise ValueError('Saved folds do not match this dataset')
    by_id = {r['id']: r for r in rows}
    for k in ('0', '1', '2'):
        held = set(plan[k])
        left = [r for r in rows if r['id'] not in held]
        right = [by_id[i] for i in plan[k]]
        if set.union(*(names(r) for r in left)) & set.union(*(names(r) for r in right)):
            raise ValueError('Saved folds have alias leakage')
        yield k, left, right


def train_crf(rows, path, joint):
    trainer = pycrfsuite.Trainer(verbose=False)
    for row in rows:
        target = convert(row)
        tags = target['tags']
        if joint:
            for span in target['spans']:
                for i in range(span['start'], span['end']):
                    tags[i] = tags[i][:2] + span['lang']
        trainer.append(features(row['text']), tags)
    trainer.set_params({'c1': 0.2, 'c2': 0.1, 'max_iterations': 75, 'feature.possible_transitions': True})
    trainer.train(str(path))
    tagger = pycrfsuite.Tagger()
    tagger.open(str(path))
    return tagger


def decode(tags):
    spans = []
    for i, tag in enumerate(tags):
        if tag == 'O':
            continue
        lang = tag[2:]
        if tag.startswith('I-') and spans and spans[-1][1] == i and spans[-1][2] == lang:
            spans[-1][1] += 1
        else:
            spans.append([i, i + 1, lang])
    return spans


def fit_languages(rows, export, out=OUT):
    votes = {}
    for r in rows:
        for t in r['titles']:
            if t['lang'] != 'unknown':
                votes.setdefault(t['value'], Counter())[t['lang']] += 1
    vec = TfidfVectorizer(analyzer='char', ngram_range=(1, 4), sublinear_tf=True, min_df=2)
    x = vec.fit_transform(list(votes))
    y = [v.most_common(1)[0][0] for v in votes.values()]
    models = {
        'crf-lr': LogisticRegression(alpha=0.2, class_weight='balanced', max_iter=500),
        'crf-svm': LinearSVC(C=1, class_weight='balanced', random_state=42, max_iter=5000),
    }
    for code, m in models.items():
        m.fit(x, y)
        if export:
            model_dir = out / code
            model_dir.mkdir(parents=True, exist_ok=True)
            obj = dict(
                version=1,
                classes=m.classes_.tolist(),
                ngram_range=vec.ngram_range,
                lowercase=True,
                sublinear_tf=True,
                norm='l2',
                vocabulary={k: int(v) for k, v in vec.vocabulary_.items()},
                idf=vec.idf_.tolist(),
                weights=m.coef_.tolist(),
                bias=m.intercept_.tolist(),
            )
            (model_dir / 'language.json').write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
            write_meta(model_dir, code)
    return vec, models


def run(code, fold, train, test, out=OUT, pred_out=None):
    start = monotonic()
    out.mkdir(parents=True, exist_ok=True)
    if fold == 'full':
        if code == 'joint':
            model_dir = out / 'joint'
            model_dir.mkdir(parents=True, exist_ok=True)
            path = model_dir / 'model.crfsuite'
        else:
            lr_dir = out / 'crf-lr'
            svm_dir = out / 'crf-svm'
            lr_dir.mkdir(parents=True, exist_ok=True)
            svm_dir.mkdir(parents=True, exist_ok=True)
            path = lr_dir / 'boundary.crfsuite'
    else:
        path = out / f'{code}-{fold}.crfsuite'

    print('start', code, fold, len(train), flush=True)
    crf = train_crf(train, path, code == 'joint')
    if fold == 'full':
        if code == 'joint':
            write_meta(out / 'joint', 'joint')
        else:
            shutil.copy2(path, out / 'crf-svm' / 'boundary.crfsuite')

    spans = [decode(crf.tag(features(r['text']))) for r in test]
    results = {}
    if code == 'joint':
        results['joint'] = spans
    else:
        vec, models = fit_languages(train, fold == 'full', out)
        values = [r['text'][a:b] for r, ss in zip(test, spans) for a, b, _ in ss]
        x = vec.transform(values)
        for k, m in models.items():
            languages = iter(m.predict(x).tolist())
            results[k] = [[[a, b, next(languages)] for a, b, _ in ss] for ss in spans]

    predictions = {r['id']: {k: v[i] for k, v in results.items()} for i, r in enumerate(test)}
    target = pred_out if pred_out is not None else out
    target.mkdir(parents=True, exist_ok=True)
    (target / f'{code}-{fold}.json').write_text(json.dumps(predictions))
    print('done', code, fold, round(monotonic() - start, 1), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--workers', type=int, default=2)
    args = parser.parse_args()
    out = EXPERIMENTS / 'three-way'
    out.mkdir(parents=True, exist_ok=True)
    train, test = read(DATASETS / 'train.jsonl'), read(DATASETS / 'test.jsonl')
    sets = [('full', train, test), *fixed_folds(train)]
    (out / 'folds.json').write_text(json.dumps({key: [row['id'] for row in held] for key, _, held in sets}))
    with ProcessPoolExecutor(args.workers) as pool:
        jobs = [pool.submit(run, code, *data, out) for data in sets for code in ['joint', 'two-stage']]
        for job in jobs:
            job.result()
