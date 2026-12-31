"""Canonical paths for training scripts. All paths are relative to the repo root."""

from pathlib import Path

TRAINING = Path(__file__).resolve().parents[1]
CACHE = TRAINING / '.cache'

DATASETS = TRAINING / 'datasets'
MODELS = TRAINING / 'models'

EXPERIMENTS = TRAINING / 'experiments'
TRAIN_PREDS = EXPERIMENTS / 'train_preds'
BENCHMARK = EXPERIMENTS / 'benchmark'
BENCH_RESULTS = BENCHMARK / 'results'
BENCH_META = BENCHMARK / 'meta'
