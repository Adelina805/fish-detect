"""Interactive crop-and-label tool for aquarium photos."""

from __future__ import annotations

import json
import re
from pathlib import Path

from flask import Flask, jsonify, render_template, request, send_from_directory
from PIL import Image

ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw"
CROPS_DIR = ROOT / "crops"
ANNOTATIONS_PATH = ROOT / "annotations.json"

LABELS = [
    {"name": "African Dwarf Frog", "slug": "african_dwarf_frog", "key": "1"},
    {"name": "Dumbo Guppy", "slug": "dumbo_guppy", "key": "2"},
    {"name": "Endler Guppy", "slug": "endler_guppy", "key": "3"},
    {"name": "Male Guppy", "slug": "male_guppy", "key": "4"},
    {"name": "Female Guppy", "slug": "female_guppy", "key": "5"},
    {"name": "Golden Tetra", "slug": "golden_tetra", "key": "6"},
    {"name": "Neon tetra", "slug": "neon_tetra", "key": "7"},
    {"name": "Betta", "slug": "betta", "key": "8"},
    {"name": "Kuhli Loach", "slug": "kuhli_loach", "key": "9"},
    {"name": "Platy", "slug": "platy", "key": "0"},
    {"name": "Zebra Danio", "slug": "zebra_danio", "key": "z"},
    {"name": "No fish", "slug": "no_fish", "key": "x"},
]

LABEL_BY_SLUG = {item["slug"]: item for item in LABELS}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
CROP_PADDING = 0.10  # 10% padding around each box

app = Flask(__name__)


def list_images() -> list[str]:
    if not RAW_DIR.exists():
        return []
    files = [
        p.name
        for p in RAW_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    ]
    return sorted(files, key=lambda name: name.lower())


def load_annotations() -> dict:
    if not ANNOTATIONS_PATH.exists():
        return {}
    with ANNOTATIONS_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_annotations(data: dict) -> None:
    with ANNOTATIONS_PATH.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def source_stem(filename: str) -> str:
    """Normalize stem for crop filenames (spaces -> underscores)."""
    stem = Path(filename).stem
    return re.sub(r"\s+", "_", stem)


def delete_prior_crops(filename: str) -> None:
    """Remove previously saved crops for this source image."""
    prefix = f"{source_stem(filename)}_box"
    for folder in CROPS_DIR.iterdir():
        if not folder.is_dir():
            continue
        for crop in folder.glob(f"{prefix}*.jpg"):
            crop.unlink(missing_ok=True)


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def crop_with_padding(
    img: Image.Image, box: dict, padding: float = CROP_PADDING
) -> Image.Image:
    """Crop using normalized [0,1] box coords with padding, clamped to image."""
    w, h = img.size
    x = float(box["x"])
    y = float(box["y"])
    bw = float(box["w"])
    bh = float(box["h"])

    pad_x = bw * padding
    pad_y = bh * padding

    left = clamp((x - pad_x) * w, 0, w - 1)
    top = clamp((y - pad_y) * h, 0, h - 1)
    right = clamp((x + bw + pad_x) * w, left + 1, w)
    bottom = clamp((y + bh + pad_y) * h, top + 1, h)

    return img.crop((int(left), int(top), int(right), int(bottom)))


@app.route("/")
def index():
    return render_template("index.html", labels=LABELS)


@app.route("/api/images")
def api_images():
    images = list_images()
    annotations = load_annotations()
    reviewed = sum(1 for name in images if name in annotations)
    return jsonify(
        {
            "images": images,
            "total": len(images),
            "reviewed": reviewed,
            "annotations": {
                name: annotations[name]
                for name in images
                if name in annotations
            },
        }
    )


@app.route("/api/image/<path:filename>")
def api_image(filename: str):
    return send_from_directory(RAW_DIR, filename)


@app.route("/api/annotation/<path:filename>")
def api_get_annotation(filename: str):
    annotations = load_annotations()
    return jsonify(annotations.get(filename, {"boxes": [], "status": "unreviewed"}))


@app.route("/api/save", methods=["POST"])
def api_save():
    payload = request.get_json(force=True)
    filename = payload.get("filename")
    boxes = payload.get("boxes", [])
    status = payload.get("status", "reviewed")

    if not filename or filename not in list_images():
        return jsonify({"ok": False, "error": "Unknown image"}), 400

    for box in boxes:
        slug = box.get("label")
        if slug not in LABEL_BY_SLUG:
            return jsonify({"ok": False, "error": f"Invalid label: {slug}"}), 400
        for key in ("x", "y", "w", "h"):
            if key not in box:
                return jsonify({"ok": False, "error": f"Missing box field: {key}"}), 400

    image_path = RAW_DIR / filename
    img = Image.open(image_path).convert("RGB")

    delete_prior_crops(filename)

    saved_files: list[str] = []
    if status != "no_fish":
        for i, box in enumerate(boxes, start=1):
            slug = box["label"]
            crop = crop_with_padding(img, box)
            out_name = f"{source_stem(filename)}_box{i}_{slug}.jpg"
            out_path = CROPS_DIR / slug / out_name
            crop.save(out_path, format="JPEG", quality=92)
            saved_files.append(str(out_path.relative_to(ROOT)))

    annotations = load_annotations()
    annotations[filename] = {
        "status": status,
        "boxes": [
            {
                "x": float(b["x"]),
                "y": float(b["y"]),
                "w": float(b["w"]),
                "h": float(b["h"]),
                "label": b["label"],
            }
            for b in boxes
        ],
        "crops": saved_files,
    }
    save_annotations(annotations)

    images = list_images()
    reviewed = sum(1 for name in images if name in annotations)
    return jsonify(
        {
            "ok": True,
            "saved": saved_files,
            "reviewed": reviewed,
            "total": len(images),
            "annotation": annotations[filename],
        }
    )


@app.route("/api/mark-no-fish", methods=["POST"])
def api_mark_no_fish():
    payload = request.get_json(force=True)
    filename = payload.get("filename")
    if not filename or filename not in list_images():
        return jsonify({"ok": False, "error": "Unknown image"}), 400

    delete_prior_crops(filename)
    annotations = load_annotations()
    annotations[filename] = {"status": "no_fish", "boxes": [], "crops": []}
    save_annotations(annotations)

    images = list_images()
    reviewed = sum(1 for name in images if name in annotations)
    return jsonify(
        {
            "ok": True,
            "reviewed": reviewed,
            "total": len(images),
            "annotation": annotations[filename],
        }
    )


def ensure_crop_dirs() -> None:
    CROPS_DIR.mkdir(parents=True, exist_ok=True)
    for item in LABELS:
        (CROPS_DIR / item["slug"]).mkdir(parents=True, exist_ok=True)
    if not ANNOTATIONS_PATH.exists():
        save_annotations({})


if __name__ == "__main__":
    ensure_crop_dirs()
    print(f"Serving {len(list_images())} images from {RAW_DIR}")
    print("Open http://127.0.0.1:5000")
    app.run(host="127.0.0.1", port=5000, debug=True)
