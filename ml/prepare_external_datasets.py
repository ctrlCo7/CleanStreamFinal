"""
Turn the two outside waste datasets into training folders CleanStream's model can learn from.

Output: ml/data/external/<waste type>/*.jpg   (one folder per CleanStream waste type)
        ml/data/external/summary.json        (what came from where)
Then train with:  python train_waste_classifier.py --extra-dir data/external [--manifest export.json]

1. WastesDataset (photos sorted into folders by waste kind). Each folder is mapped to a CleanStream
   waste type. Diagrams and animations (.svg, .gif), tiny images and duplicate files are left out.
2. Waterway-waste-Datasets/RFT (river photos with a box around each floating item, Pascal VOC
   .xml). Each box is cut out with some of the water around it and saved under its waste type.
   Branches, leaves and grass go to "natural_debris": not waste, so the model learns not to call
   them waste. The app ignores that answer and keeps its own result.

Run from the project folder:
    python ml/prepare_external_datasets.py --wastes <path to WastesDataset> --waterway <path to Waterway-waste-Datasets>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

from PIL import Image, ImageOps

# WastesDataset folder -> CleanStream waste type (None = left out)
WASTES_MAP = {
    "batteries": "hazardous_waste",
    "paints": "hazardous_waste",
    "pesticides": "hazardous_waste",
    "e-waste": "e_waste",
    "platics_bags_wrappers": "plastic_bag",
    "stroform_product": "styrofoam",
    "ceramic_product": "mixed_waste",
    "diapers": "mixed_waste",
    "sanitary_napkin": "mixed_waste",
    "coffee_tea_bags": "food_waste",
    "egg_shells": "food_waste",
    "food_scraps": "food_waste",
    "kitchen_waste": "food_waste",
    "yard_trimmings": None,          # garden waste: no matching CleanStream type
    "cans_all_type": "metal_can",
    "glass_containers": "glass_bottle",
    "paper_products": "paper_waste",
    "plastic_bottles": "plastic_bottle",
}

# Waterway (RFT) box label -> CleanStream waste type (None = left out)
WATERWAY_MAP = {
    "bottle": "plastic_bottle",        # floating bottles in this dataset are plastic
    "plastic-bag": "plastic_bag",
    "milk-box": "cardboard",           # cartons; the app also files cartons under cardboard
    "plastic-garbage": "mixed_waste",
    "branch": "natural_debris",
    "leaf": "natural_debris",
    "grass": "natural_debris",
    "ball": None,                      # too few (49) and not a CleanStream type
}

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}
MIN_SIDE = 100        # whole photos smaller than this are left out
MIN_BOX = 20          # boxes smaller than this (px) are too small to learn from
BOX_PAD = 0.4         # keep 40% of the box size around each cut-out, for the water context
MAX_SIDE = 640
# File names that mark a web image as a diagram, poster or drawing rather than a photo.
NOT_A_PHOTO = re.compile(r"vector|illustrat|icon|poster|infographic|logo|clipart|cartoon|diagram|_fig|fig[0-9]|_html|-ga[0-9]|-fx[0-9]|sign-for|template|chart|flowchart|graph|drawing|mock-up|mockup", re.I)


def fingerprint(img: Image.Image) -> str:
    """Same picture saved twice (or as ' - Copy') gives the same fingerprint."""
    small = img.convert("L").resize((16, 16), Image.BILINEAR)
    return hashlib.sha1(small.tobytes()).hexdigest()


def save(img: Image.Image, path: str) -> None:
    img = img.convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    img.save(path, "JPEG", quality=90)


def safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", name)[:60]


def prepare_wastes(root: str, out: str, seen: set, stats: dict) -> None:
    for dirpath, _, files in os.walk(root):
        folder = os.path.basename(dirpath)
        if folder not in WASTES_MAP:
            continue
        target = WASTES_MAP[folder]
        for f in sorted(files):
            ext = os.path.splitext(f)[1].lower()
            key = f"wastes/{folder}"
            if target is None:
                stats["left_out"][key] += 1
                continue
            if ext not in IMAGE_EXT:
                stats["skipped_format"][key] += 1
                continue
            if NOT_A_PHOTO.search(f):
                stats["not_a_photo"][key] += 1
                continue
            try:
                img = ImageOps.exif_transpose(Image.open(os.path.join(dirpath, f)))
                img.load()
            except Exception:
                stats["unreadable"][key] += 1
                continue
            if min(img.size) < MIN_SIDE:
                stats["too_small"][key] += 1
                continue
            fp = fingerprint(img)
            if fp in seen:
                stats["duplicates"][key] += 1
                continue
            seen.add(fp)
            os.makedirs(os.path.join(out, target), exist_ok=True)
            save(img, os.path.join(out, target, f"wastes__{safe(folder)}__{safe(os.path.splitext(f)[0])}.jpg"))
            stats["written"][target] += 1
            stats["by_source"][key] += 1


def prepare_waterway(root: str, out: str, seen: set, stats: dict) -> None:
    rft = os.path.join(root, "datasets", "RFT")
    images = {}
    for dirpath, _, files in os.walk(os.path.join(rft, "images")):
        for f in files:
            images[os.path.splitext(f)[0]] = os.path.join(dirpath, f)
    for xml_name in sorted(os.listdir(os.path.join(rft, "xml"))):
        stem = os.path.splitext(xml_name)[0]
        if stem not in images:
            stats["unreadable"]["waterway/missing-image"] += 1
            continue
        tree = ET.parse(os.path.join(rft, "xml", xml_name))
        img = Image.open(images[stem]).convert("RGB")
        W, H = img.size
        for k, obj in enumerate(tree.findall("object")):
            name = obj.findtext("name", "").strip()
            target = WATERWAY_MAP.get(name)
            key = f"waterway/{name}"
            if target is None:
                stats["left_out"][key] += 1
                continue
            b = obj.find("bndbox")
            x0, y0, x1, y1 = (int(float(b.findtext(t))) for t in ("xmin", "ymin", "xmax", "ymax"))
            bw, bh = x1 - x0, y1 - y0
            if min(bw, bh) < MIN_BOX:
                stats["too_small"][key] += 1
                continue
            side = max(bw, bh) * (1 + 2 * BOX_PAD)   # square cut-out centred on the item
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            l, t = max(0, int(cx - side / 2)), max(0, int(cy - side / 2))
            r, btm = min(W, int(cx + side / 2)), min(H, int(cy + side / 2))
            crop = img.crop((l, t, r, btm))
            fp = fingerprint(crop)
            if fp in seen:
                stats["duplicates"][key] += 1
                continue
            seen.add(fp)
            os.makedirs(os.path.join(out, target), exist_ok=True)
            # The source photo's name stays in the file name, so training can keep every cut-out
            # of one river photo on the same side of the train/test split.
            save(crop, os.path.join(out, target, f"waterway__{stem}__{k}_{safe(name)}.jpg"))
            stats["written"][target] += 1
            stats["by_source"][key] += 1


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--wastes", help="path to WastesDataset")
    p.add_argument("--waterway", help="path to Waterway-waste-Datasets")
    p.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "external"))
    p.add_argument("--append", action="store_true", help="add to an earlier run's summary instead of replacing it")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    stats = defaultdict(Counter)
    summary_path = os.path.join(args.out, "summary.json")
    if args.append and os.path.exists(summary_path):
        with open(summary_path, encoding="utf-8") as f:
            old = json.load(f)
        stats["written"].update(old.get("classes", {}))
        stats["by_source"].update(old.get("bySource", {}))
        for k, v in old.get("leftOut", {}).items():
            stats[k].update(v)
    seen: set = set()
    if args.wastes:
        print("WastesDataset…")
        prepare_wastes(args.wastes, args.out, seen, stats)
    if args.waterway:
        print("Waterway-waste-Datasets…")
        prepare_waterway(args.waterway, args.out, seen, stats)
    summary = {
        "format": "cleanstream-external-training-data",
        "classes": dict(sorted(stats["written"].items())),
        "total": sum(stats["written"].values()),
        "bySource": dict(sorted(stats["by_source"].items())),
        "leftOut": {k: dict(sorted(v.items())) for k, v in stats.items()
                    if k in ("left_out", "not_a_photo", "skipped_format", "unreadable", "too_small", "duplicates")},
        "mapping": {"WastesDataset": WASTES_MAP, "Waterway-waste-Datasets (RFT)": WATERWAY_MAP},
        "notes": "natural_debris is a 'not waste' class; the app ignores that answer.",
    }
    with open(summary_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    print(json.dumps({"classes": summary["classes"], "total": summary["total"], "leftOut": summary["leftOut"]}, indent=2))


if __name__ == "__main__":
    main()
