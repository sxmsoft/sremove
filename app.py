from functools import lru_cache
from io import BytesIO
from pathlib import Path
from tempfile import gettempdir
from threading import Lock, Thread
from time import time
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

from flask import Flask, jsonify, make_response, render_template, request, send_file
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError
from rembg import new_session, remove
from scipy import ndimage
from werkzeug.utils import secure_filename


ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_MODELS = {
    "birefnet-general-lite",
    "isnet-general-use",
    "u2net",
    "u2netp",
}
MAX_FILE_SIZE = 30 * 1024 * 1024
DEFAULT_MODEL = "birefnet-general-lite"
JOB_RETENTION_SECONDS = 60 * 60
BATCH_ROOT = Path(gettempdir()) / "sremove-batch-jobs"
BATCH_ROOT.mkdir(parents=True, exist_ok=True)

app = Flask(__name__, template_folder="templates", static_folder="static")
app.config["MAX_CONTENT_LENGTH"] = MAX_FILE_SIZE

batch_jobs: dict[str, dict] = {}
batch_jobs_lock = Lock()


def is_allowed_file(filename: str) -> bool:
    return Path(filename).suffix.lower() in ALLOWED_EXTENSIONS


def parse_checkbox(value: str | None) -> bool:
    return str(value).lower() in {"1", "true", "on", "yes"}


def parse_bounded_int(
    value: str | None,
    default: int,
    minimum: int,
    maximum: int,
) -> int:
    try:
        parsed = int(value) if value is not None else default
    except (TypeError, ValueError):
        parsed = default

    return max(minimum, min(maximum, parsed))


def parse_model_name(value: str | None) -> str:
    if value in ALLOWED_MODELS:
        return value

    return DEFAULT_MODEL


def parse_processing_options(form_data) -> dict:
    return {
        "model_name": parse_model_name(form_data.get("model")),
        "alpha_matting": parse_checkbox(form_data.get("alpha_matting")),
        "post_process_mask": parse_checkbox(form_data.get("post_process_mask")),
        "foreground_threshold": parse_bounded_int(
            form_data.get("alpha_matting_foreground_threshold"),
            default=245,
            minimum=180,
            maximum=255,
        ),
        "background_threshold": parse_bounded_int(
            form_data.get("alpha_matting_background_threshold"),
            default=8,
            minimum=0,
            maximum=80,
        ),
        "erode_size": parse_bounded_int(
            form_data.get("alpha_matting_erode_size"),
            default=3,
            minimum=0,
            maximum=40,
        ),
    }


def error_response(message: str, status_code: int):
    return jsonify({"error": message}), status_code


def estimate_background_color(original_rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    height, width = alpha.shape
    border = max(2, min(height, width) // 48)
    border_mask = np.zeros((height, width), dtype=bool)
    border_mask[:border, :] = True
    border_mask[-border:, :] = True
    border_mask[:, :border] = True
    border_mask[:, -border:] = True

    candidate_mask = border_mask & (alpha <= 0.05)

    if candidate_mask.sum() < 64:
        candidate_mask = alpha <= 0.05

    if candidate_mask.sum() < 64:
        candidate_mask = border_mask

    if candidate_mask.sum() == 0:
        return np.array([255.0, 255.0, 255.0], dtype=np.float32)

    return np.median(original_rgb[candidate_mask], axis=0).astype(np.float32)


def refine_alpha(alpha_channel: np.ndarray) -> np.ndarray:
    refined = alpha_channel.astype(np.uint8).copy()
    core_mask = refined >= 220

    if core_mask.any():
        filled_core = ndimage.binary_fill_holes(core_mask)
        closed_core = ndimage.binary_closing(
            filled_core,
            structure=np.ones((3, 3), dtype=bool),
        )
        refined[closed_core] = 255

    transparent_mask = refined <= 1
    if transparent_mask.any():
        refined[transparent_mask] = 0

    return refined


def decontaminate_cutout(original_image: Image.Image, cutout_bytes: bytes) -> bytes:
    original_rgba = np.asarray(original_image.convert("RGBA"), dtype=np.float32)
    cutout_image = Image.open(BytesIO(cutout_bytes)).convert("RGBA")
    cutout_rgba = np.asarray(cutout_image, dtype=np.float32)

    refined_alpha = refine_alpha(cutout_rgba[..., 3])
    alpha = refined_alpha.astype(np.float32) / 255.0
    original_rgb = original_rgba[..., :3]
    cutout_rgb = cutout_rgba[..., :3]
    background_rgb = estimate_background_color(original_rgb, alpha)

    output_rgb = cutout_rgb.copy()
    edge_mask = (alpha > 0.0) & (alpha < 0.98)

    if edge_mask.any():
        solved_foreground = (
            original_rgb - background_rgb * (1.0 - alpha[..., None])
        ) / np.clip(alpha[..., None], 1e-3, 1.0)
        solved_foreground = np.clip(solved_foreground, 0, 255)

        edge_strength = np.clip((0.98 - alpha) / 0.98, 0.0, 1.0)[..., None]
        blended_edges = cutout_rgb * (1.0 - edge_strength) + solved_foreground * edge_strength
        output_rgb[edge_mask] = blended_edges[edge_mask]

    output_rgba = np.dstack((output_rgb, refined_alpha[..., None]))
    output_rgba[refined_alpha <= 1, :3] = 0
    output_image = Image.fromarray(np.clip(output_rgba, 0, 255).astype(np.uint8), "RGBA")

    output_stream = BytesIO()
    output_image.save(output_stream, format="PNG")
    return output_stream.getvalue()


def process_image_bytes(filename: str, original_bytes: bytes, options: dict) -> dict:
    pil_image = Image.open(BytesIO(original_bytes))
    pil_image = ImageOps.exif_transpose(pil_image).convert("RGBA")
    image_width, image_height = pil_image.size

    normalized_stream = BytesIO()
    pil_image.save(normalized_stream, format="PNG")

    output_bytes = remove(
        normalized_stream.getvalue(),
        alpha_matting=options["alpha_matting"],
        alpha_matting_foreground_threshold=options["foreground_threshold"],
        alpha_matting_background_threshold=options["background_threshold"],
        alpha_matting_erode_size=options["erode_size"],
        post_process_mask=options["post_process_mask"],
        session=get_rembg_session(options["model_name"]),
        force_return_bytes=True,
    )
    output_bytes = decontaminate_cutout(pil_image, output_bytes)

    return {
        "bytes": output_bytes,
        "filename": f"{Path(filename).stem}-sremove-hd.png",
        "width": image_width,
        "height": image_height,
        "model_name": options["model_name"],
    }


def cleanup_expired_jobs():
    now = time()
    expired_job_ids: list[str] = []

    with batch_jobs_lock:
        for job_id, job in batch_jobs.items():
            if job["status"] == "processing":
                continue

            if now - job["updated_at"] > JOB_RETENTION_SECONDS:
                expired_job_ids.append(job_id)

        for job_id in expired_job_ids:
            job = batch_jobs.pop(job_id, None)
            if not job:
                continue

            job_dir = Path(job["job_dir"])
            if job_dir.exists():
                for path in sorted(job_dir.rglob("*"), reverse=True):
                    if path.is_file():
                        path.unlink(missing_ok=True)
                    elif path.is_dir():
                        path.rmdir()
                job_dir.rmdir()


def touch_job(job_id: str):
    with batch_jobs_lock:
        job = batch_jobs.get(job_id)
        if job:
            job["updated_at"] = time()


def create_batch_job(total: int, options: dict) -> dict:
    cleanup_expired_jobs()
    job_id = uuid4().hex
    job_dir = BATCH_ROOT / job_id
    input_dir = job_dir / "input"
    output_dir = job_dir / "output"
    input_dir.mkdir(parents=True, exist_ok=True)
    output_dir.mkdir(parents=True, exist_ok=True)

    job = {
        "job_id": job_id,
        "status": "queued",
        "message": "Queued",
        "total": total,
        "processed": 0,
        "succeeded": 0,
        "failed": 0,
        "current_index": 0,
        "current_filename": "",
        "job_dir": str(job_dir),
        "zip_path": "",
        "options": options,
        "files": [],
        "created_at": time(),
        "updated_at": time(),
    }

    with batch_jobs_lock:
        batch_jobs[job_id] = job

    return job


def serialize_batch_job(job: dict) -> dict:
    progress = 0
    if job["total"]:
        progress_units = float(job["processed"])
        if job["status"] == "processing" and job["current_index"] > job["processed"]:
            progress_units += 0.5

        progress = round((progress_units / job["total"]) * 100, 2)

    return {
        "job_id": job["job_id"],
        "status": job["status"],
        "message": job["message"],
        "total": job["total"],
        "processed": job["processed"],
        "succeeded": job["succeeded"],
        "failed": job["failed"],
        "current_index": job["current_index"],
        "current_filename": job["current_filename"],
        "progress": progress,
        "files": job["files"],
        "download_ready": bool(job["zip_path"]),
    }


def update_batch_job(job_id: str, **fields):
    with batch_jobs_lock:
        job = batch_jobs.get(job_id)
        if not job:
            return

        job.update(fields)
        job["updated_at"] = time()


def run_batch_job(job_id: str):
    with batch_jobs_lock:
        job = batch_jobs.get(job_id)
        if not job:
            return
        options = job["options"]
        files = [dict(item) for item in job["files"]]
        job["status"] = "processing"
        job["message"] = "Initializing model"
        job["updated_at"] = time()

    output_dir = Path(batch_jobs[job_id]["job_dir"]) / "output"
    zip_path = Path(batch_jobs[job_id]["job_dir"]) / f"{job_id}-sremove-batch.zip"
    report_lines = ["S.Remove batch report", ""]

    try:
        with ZipFile(zip_path, "w", ZIP_DEFLATED) as archive:
            for index, file_item in enumerate(files, start=1):
                update_batch_job(
                    job_id,
                    current_index=index,
                    current_filename=file_item["original_name"],
                    message=f"Removing background from {file_item['original_name']}",
                )

                with batch_jobs_lock:
                    current_job = batch_jobs.get(job_id)
                    if current_job:
                        current_job["files"][index - 1]["status"] = "processing"
                        current_job["updated_at"] = time()

                try:
                    original_bytes = Path(file_item["source_path"]).read_bytes()
                    processed = process_image_bytes(
                        file_item["original_name"],
                        original_bytes,
                        options,
                    )

                    output_path = output_dir / processed["filename"]
                    output_path.write_bytes(processed["bytes"])
                    archive.write(output_path, arcname=processed["filename"])

                    with batch_jobs_lock:
                        current_job = batch_jobs.get(job_id)
                        if current_job:
                            current_job["processed"] += 1
                            current_job["succeeded"] += 1
                            current_job["files"][index - 1]["status"] = "completed"
                            current_job["files"][index - 1]["output_name"] = processed["filename"]
                            current_job["message"] = f"Finished {processed['filename']}"
                            current_job["updated_at"] = time()
                except Exception:
                    report_lines.append(f"- Failed: {file_item['original_name']}")
                    with batch_jobs_lock:
                        current_job = batch_jobs.get(job_id)
                        if current_job:
                            current_job["processed"] += 1
                            current_job["failed"] += 1
                            current_job["files"][index - 1]["status"] = "failed"
                            current_job["files"][index - 1]["error"] = "Processing failed."
                            current_job["message"] = f"Failed on {file_item['original_name']}"
                            current_job["updated_at"] = time()

            if len(report_lines) > 2:
                archive.writestr("batch-report.txt", "\n".join(report_lines))

        with batch_jobs_lock:
            current_job = batch_jobs.get(job_id)
            if not current_job:
                return

            current_job["status"] = "completed"
            current_job["message"] = (
                f"Batch finished. {current_job['succeeded']} of {current_job['total']} files are ready."
            )
            current_job["zip_path"] = str(zip_path)
            current_job["current_index"] = current_job["total"]
            current_job["updated_at"] = time()

        touch_job(job_id)
    except Exception:
        update_batch_job(
            job_id,
            status="failed",
            message="Batch processing failed before the ZIP could be prepared.",
        )


@lru_cache(maxsize=len(ALLOWED_MODELS))
def get_rembg_session(model_name: str):
    return new_session(model_name=model_name)


@app.get("/")
def index():
    return render_template("landing.html")


@app.get("/studio")
def studio():
    return render_template("studio.html")


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


@app.post("/api/remove-background")
def remove_background():
    if "image" not in request.files:
        return error_response("No image was provided.", 400)

    image_file = request.files["image"]

    if not image_file.filename:
        return error_response("Choose an image before starting the cleanup.", 400)

    if not is_allowed_file(image_file.filename):
        return error_response(
            "Only PNG, JPG, JPEG, and WEBP files are supported.",
            400,
        )

    options = parse_processing_options(request.form)

    try:
        original_bytes = image_file.read()

        if not original_bytes:
            return error_response("The uploaded file is empty.", 400)

        processed = process_image_bytes(image_file.filename, original_bytes, options)
    except UnidentifiedImageError:
        return error_response("The file could not be read as an image.", 400)
    except Exception:
        return error_response(
            "Background removal failed unexpectedly. Try another model or edge setting.",
            500,
        )

    response = make_response(processed["bytes"])
    response.headers["Content-Type"] = "image/png"
    response.headers["Content-Disposition"] = f'inline; filename="{processed["filename"]}"'
    response.headers["X-Image-Width"] = str(processed["width"])
    response.headers["X-Image-Height"] = str(processed["height"])
    response.headers["X-Model-Name"] = processed["model_name"]
    response.headers["X-Resolution-Lock"] = "native"
    return response


@app.post("/api/batch-remove")
def batch_remove():
    image_files = request.files.getlist("images")
    valid_image_files = [file for file in image_files if file and file.filename]

    if not valid_image_files:
        return error_response("Choose at least one image for batch removal.", 400)

    options = parse_processing_options(request.form)
    job = create_batch_job(len(valid_image_files), options)
    input_dir = Path(job["job_dir"]) / "input"

    prepared_files = []
    for index, image_file in enumerate(valid_image_files, start=1):
        if not is_allowed_file(image_file.filename):
            return error_response(
                "Batch mode supports only PNG, JPG, JPEG, and WEBP files.",
                400,
            )

        original_bytes = image_file.read()
        if not original_bytes:
            continue

        safe_name = secure_filename(image_file.filename) or f"image-{index}.png"
        stored_name = f"{index:03d}-{safe_name}"
        source_path = input_dir / stored_name
        source_path.write_bytes(original_bytes)
        prepared_files.append(
            {
                "original_name": image_file.filename,
                "stored_name": stored_name,
                "source_path": str(source_path),
                "status": "queued",
            }
        )

    if not prepared_files:
        return error_response("No valid image payloads were uploaded.", 400)

    with batch_jobs_lock:
        current_job = batch_jobs.get(job["job_id"])
        if current_job:
            current_job["total"] = len(prepared_files)
            current_job["files"] = prepared_files
            current_job["updated_at"] = time()

    worker = Thread(target=run_batch_job, args=(job["job_id"],), daemon=True)
    worker.start()

    return jsonify(
        {
            "job_id": job["job_id"],
            "status": "queued",
            "message": "Batch job started.",
        }
    )


@app.get("/api/batch-status/<job_id>")
def batch_status(job_id: str):
    cleanup_expired_jobs()

    with batch_jobs_lock:
        job = batch_jobs.get(job_id)
        if not job:
            return error_response("Batch job not found or expired.", 404)

        return jsonify(serialize_batch_job(job))


@app.get("/api/batch-download/<job_id>")
def batch_download(job_id: str):
    cleanup_expired_jobs()

    with batch_jobs_lock:
        job = batch_jobs.get(job_id)
        if not job:
            return error_response("Batch job not found or expired.", 404)
        if not job["zip_path"]:
            return error_response("The batch ZIP is not ready yet.", 409)

        zip_path = Path(job["zip_path"])

    if not zip_path.exists():
        return error_response("The batch ZIP could not be found on disk.", 404)

    return send_file(
        zip_path,
        mimetype="application/zip",
        as_attachment=True,
        download_name=f"sremove-batch-{job_id[:8]}.zip",
    )


@app.errorhandler(413)
def file_too_large(_error):
    return error_response("File size exceeds the 30 MB upload limit.", 413)


if __name__ == "__main__":
    app.run(debug=True)
