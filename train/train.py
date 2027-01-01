"""Trains the command model: hashed word and character n-grams, averaged, into one small layer."""
import json
import os
import struct
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SEED, BUCKETS, DIM, HIDDEN, EPOCHS, BATCH = 1234, 1 << 14, 48, 96, 8, 256


def fnv(s):
    h = 2166136261
    for c in s.encode():
        h = ((h ^ c) * 16777619) & 0xFFFFFFFF
    return h


def features(text):
    out, prev = [], "^"
    for w in text.split():
        out.append("w " + w)
        out.append("b " + prev + " " + w)
        prev = w
        t = "<" + w + ">"
        for n in (3, 4, 5):
            out.extend(t[i:i + n] for i in range(len(t) - n + 1))
    out.append("b " + prev + " $")
    return [fnv(f) % BUCKETS for f in out]


def load(path):
    ys, texts = [], []
    for line in open(path):
        y, text = line.rstrip("\n").split("\t")
        ys.append(int(y))
        texts.append(text)
    return np.array(ys), texts


def hashed(texts):
    return [np.array(features(t), dtype=np.int32) for t in texts]


def forward(p, data, ids, drop=None):
    feats = [data[i] for i in ids]
    if drop is not None:
        feats = [f[drop.random(len(f)) > 0.12] if len(f) > 4 else f for f in feats]
    lens = np.array([max(len(f), 1) for f in feats])
    flat = np.concatenate([f if len(f) else np.zeros(1, np.int32) for f in feats])
    starts = np.concatenate([[0], np.cumsum(lens)[:-1]])
    x = np.add.reduceat(p["E"][flat], starts, axis=0) / lens[:, None]
    h = np.maximum(x @ p["W1"] + p["b1"], 0)
    return flat, lens, x, h, h @ p["W2"] + p["b2"]


def softmax(z):
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def train(data, y, classes):
    rng = np.random.default_rng(SEED)
    p = {
        "E": rng.normal(0, 0.1, (BUCKETS, DIM)).astype(np.float32),
        "W1": rng.normal(0, (2 / DIM) ** 0.5, (DIM, HIDDEN)).astype(np.float32),
        "b1": np.zeros(HIDDEN, np.float32),
        "W2": rng.normal(0, (1 / HIDDEN) ** 0.5, (HIDDEN, classes)).astype(np.float32),
        "b2": np.zeros(classes, np.float32),
    }
    m = {k: np.zeros_like(v) for k, v in p.items()}
    v = {k: np.zeros_like(a) for k, a in p.items()}
    steps, t = EPOCHS * (len(y) // BATCH), 0
    for epoch in range(EPOCHS):
        order = rng.permutation(len(y))
        loss = 0.0
        for at in range(0, len(y) - BATCH + 1, BATCH):
            ids = order[at:at + BATCH]
            flat, lens, x, h, z = forward(p, data, ids, drop=rng)
            q = softmax(z)
            target = np.full_like(q, 0.03 / classes)
            target[np.arange(BATCH), y[ids]] += 0.97
            loss -= float((target * np.log(q + 1e-9)).sum()) / BATCH
            dz = (q - target) / BATCH
            g = {"W2": h.T @ dz, "b2": dz.sum(0)}
            dh = (dz @ p["W2"].T) * (h > 0)
            g["W1"], g["b1"] = x.T @ dh, dh.sum(0)
            dbag = dh @ p["W1"].T
            used, inv = np.unique(flat, return_inverse=True)
            ge = np.zeros((len(used), DIM), np.float32)
            np.add.at(ge, inv, np.repeat(dbag / lens[:, None], lens, axis=0))
            t += 1
            rate = min(1.0, t / 100) * (1 - 0.95 * t / steps)
            for k, grad in g.items():
                m[k] = 0.9 * m[k] + 0.1 * grad
                v[k] = 0.99 * v[k] + 0.01 * grad * grad
                p[k] -= 0.004 * rate * m[k] / (np.sqrt(v[k]) + 1e-8)
            # Only the rows seen in this batch move, each with its own running average.
            m["E"][used] = 0.9 * m["E"][used] + 0.1 * ge
            v["E"][used] = 0.99 * v["E"][used] + 0.01 * ge * ge
            p["E"][used] -= 0.02 * rate * m["E"][used] / (np.sqrt(v["E"][used]) + 1e-8)
        print(f"epoch {epoch + 1}/{EPOCHS} loss {loss / (len(y) // BATCH):.3f}", flush=True)
    return p


def logits(p, data):
    return np.concatenate([forward(p, data, np.arange(a, min(a + 512, len(data))))[4] for a in range(0, len(data), 512)])


def temperature(z, y):
    grid = np.exp(np.linspace(np.log(0.5), np.log(8), 200))
    return float(min(grid, key=lambda t: -np.log(softmax(z / t)[np.arange(len(y)), y] + 1e-9).mean()))


def quantise(a):
    scale = float(np.abs(a).max() / 127)
    return np.round(a / scale).astype(np.int8), scale


def main(out):
    labels = json.load(open(os.path.join(HERE, "data/labels.json")))
    y, texts = load(os.path.join(HERE, "data/train.tsv"))
    dev_y, dev_texts = load(os.path.join(HERE, "data/dev.tsv"))
    p = train(hashed(texts), y, len(labels))

    # Weights are shipped as 8-bit integers, so everything after this point is measured on the rounded model.
    scales = {}
    for k in ("E", "W1", "W2"):
        q, scales[k] = quantise(p[k])
        p[k] = q.astype(np.float32) * scales[k]
        p["q" + k] = q
    z = logits(p, hashed(dev_texts))
    t = temperature(z, dev_y)
    probs = softmax(z / t)
    right = probs.argmax(1) == dev_y
    sure = probs.max(1)
    print(f"dev accuracy {right.mean():.3f}, temperature {t:.2f}")
    for lo, hi in ((0.7, 1.01), (0.25, 0.7), (0, 0.25)):
        pick = (sure >= lo) & (sure < hi)
        if pick.any():
            print(f"  confidence {lo:.2f}-{min(hi, 1):.2f}: {pick.sum()} orders, {right[pick].mean():.2f} right, mean confidence {sure[pick].mean():.2f}")

    header = {"labels": labels, "buckets": BUCKETS, "dim": DIM, "hidden": HIDDEN, "temperature": t, "scales": [scales["E"], scales["W1"], scales["W2"]]}
    if out:
        blob = json.dumps(header, separators=(",", ":")).encode()
        blob += b" " * (-(4 + len(blob)) % 4)
        body = [p["qE"].tobytes(), p["qW1"].tobytes(), p["qW2"].tobytes(), p["b1"].astype("<f4").tobytes(), p["b2"].astype("<f4").tobytes()]
        with open(out, "wb") as f:
            f.write(struct.pack("<I", len(blob)) + blob + b"".join(body))
        # What Python makes of every development and training-sample sentence, for the browser code to match.
        sample = open(os.path.join(HERE, "data/check.txt")).read().split("\n") + texts[::1500]
        ref = softmax(logits(p, hashed(sample)) / t)
        json.dump({"texts": sample, "probs": np.round(ref, 6).tolist()}, open(os.path.join(HERE, "data/reference.json"), "w"))
        print(f"wrote {out}: {os.path.getsize(out) / 1e6:.2f} MB")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
