"""Verify and train the current release dataset."""
import json
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor

from dataset import aliases, conflicting, read, union
from experiment import MODEL_IDS, run, write_meta
from features import extract
from paths import DATASETS, EXPERIMENTS, MODELS
from predict import infer, load_models, normalize_predictions
from to_bio import convert

ROOT = DATASETS


def evaluate(rows, predictions):
    counts = {k: Counter() for k in MODEL_IDS}
    for r in rows:
        truth = {(s['start'], s['end'], s['lang']) for s in convert(r)['spans']}
        for k, c in counts.items():
            actual = set(map(tuple, predictions[r['id']][k]))
            c['rows'] += 1
            c['exact'] += actual == truth
            c['boundaries'] += {(a, b) for a, b, _ in actual} == {(a, b) for a, b, _ in truth}
            c['hits'] += len(actual & truth)
            c['total'] += len(actual) + len(truth)
    for c in counts.values():
        c['typed_f1'] = 2 * c['hits'] / c['total']
    return counts


def score(path, rows, verify=False, pred_dir=EXPERIMENTS):
    models = load_models(path)
    predictions = {row['id']: infer(row['text'], models) for row in rows}
    if verify:
        two_stage, joint = [json.loads((pred_dir / f'{key}-full.json').read_text()) for key in ('two-stage', 'joint')]
        assert predictions == {id_: normalize_predictions({**joint[id_], **two_stage[id_]}) for id_ in joint}
    return evaluate(rows, predictions)


def verify(train, test):
    rows = train + test
    assert len(train) > 0 and len(test) == 1000
    assert not union(train) & union(test)
    assert not conflicting(rows)
    assert max(Counter(k for r in train for k in aliases(r)).values()) <= 4
    for key in ('id', 'text'):
        assert len({r[key] for r in rows}) == len(rows)
    for row in rows:
        spans = extract(row['text'], convert(row)['tags'])
        assert [value for _, _, value in spans] == [title['value'] for title in row['titles']] and spans, row['id']
    print('Verified', len(train), len(test), flush=True)


if __name__ == '__main__':
    train, test = [read(ROOT / f'{name}.jsonl') for name in ('train', 'test')]
    verify(train, test)
    path = MODELS
    if '--train' in sys.argv:
        path.mkdir(parents=True, exist_ok=True)
        EXPERIMENTS.mkdir(parents=True, exist_ok=True)
        with ProcessPoolExecutor(2) as pool:
            jobs = [pool.submit(run, key, 'full', train, test, path, EXPERIMENTS) for key in ('joint', 'two-stage')]
            for job in jobs:
                job.result()
    if '--train' in sys.argv or '--score' in sys.argv:
        result = score(path, test, True, EXPERIMENTS)
        EXPERIMENTS.mkdir(parents=True, exist_ok=True)
        (EXPERIMENTS / 'metrics.json').write_text(json.dumps(result, indent=2) + '\n')
        for model_id in MODEL_IDS:
            write_meta(path / model_id, model_id, dict(result[model_id]))
        print([(key, value['boundaries'], value['exact']) for key, value in result.items()])
