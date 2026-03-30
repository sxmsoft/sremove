# S.Remove

S.Remove is a background removal web app powered by `rembg`, built with a polished HTML/CSS/JS frontend and a Flask backend.

## What It Does

- Keeps a minimal product landing page at `/`
- Moves the actual workspace to `/studio`
- Removes backgrounds with configurable rembg models
- Defaults to a cleaner BiRefNet-based quality profile
- Adds detailed edge cleanup controls
- Lets you manually erase leftover fragments in-browser
- Lets you restore subject pixels if the AI removes too much
- Adds magnified inspection plus temporary black or white matte previews
- Supports batch removal with live progress and ZIP download
- Exports a transparent PNG at the original uploaded resolution

## Run Locally

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

Then open `http://127.0.0.1:5000`.

- Landing page: `http://127.0.0.1:5000/`
- Studio workspace: `http://127.0.0.1:5000/studio`

## Notes

- The first request for a model may take longer because rembg can download model weights.
- The backend now applies an additional edge decontamination pass to reduce fringe and color spill.
- Supported inputs: PNG, JPG, JPEG, WEBP
- Upload limit: 30 MB
- Output format: transparent PNG
- Manual edits are exported from the browser canvas at the image's native dimensions
- Batch mode does not include manual editing, so difficult images may still need a single-image cleanup pass
