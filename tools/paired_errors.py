from collections import defaultdict
import numpy as np


def patient_interval(pairs):
    """Paired, meal-weighted MAE difference, resampling complete patients."""
    if not pairs:
        return None
    grouped = defaultdict(list)
    for patient, last, _, meal in pairs:
        grouped[patient].append(meal-last)
    if len(grouped) < 2:
        return None
    totals = np.array([sum(values) for values in grouped.values()])
    sizes = np.array([len(values) for values in grouped.values()])
    draws = np.random.default_rng(42).integers(len(sizes), size=(2000, len(sizes)))
    deltas = totals[draws].sum(axis=1) / sizes[draws].sum(axis=1)
    return np.quantile(deltas, [.025, .975]).tolist()
