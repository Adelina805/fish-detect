# Fish Crop & Label

Interactive tool to draw boxes around aquarium critters and save labeled crops.

## Setup

```bash
cd fish-detect
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

- `data/raw/` — original aquarium photos  
- `crops/<label>/` — labeled single-subject crops  
- `annotations.json` — box coordinates and labels from the tool

## Run

```bash
source .venv/bin/activate
python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000).

## Usage

1. Drag on the image to draw a box (multiple boxes per photo are fine).
2. Click a label button (or press `1`–`9`, `0`, `z`, `x`) to tag the selected box.
3. Press **Save crops** (`S`) — crops go into `crops/<label>/` with ~10% padding.
4. Use **No fish** for empty / unusable frames.
5. **Next** / **Prev** (`N` / `P`) to move through the set; check **Unreviewed only** to skip finished ones.

Re-opening a reviewed image reloads its boxes. Saving again replaces that image’s prior crops.

Annotations are stored in `annotations.json`.
