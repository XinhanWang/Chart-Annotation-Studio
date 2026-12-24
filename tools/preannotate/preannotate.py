#!/usr/bin/env python3
"""
Chart-Annotation-Studio Batch AI Pre-Annotation Tool (L0 + L1 Visual Self-Check)

Pipeline:
  - Level 0 (L0): Multimodal VLM generates Chart-Annotation-Studio pre-annotation JSON
    using the official prompt, validated offline against Chart-Annotation-Studio's
    importAiPreannotation + validate + makeSpec pipeline (with 1x deterministic error-repair).
  - Level 1 (L1): For supported charts with pixel measurements, renders all detected
    calibration points and data markers onto an upscaled overlay image, sends both the
    original chart and overlay back to the VLM for 1 round of visual alignment refinement,
    re-validates, and safely falls back to L0 if L1 introduces any schema error.

Dependencies:
  pip install pillow requests
Optional (recommended for exact Chart-Annotation-Studio offline validation):
  Node.js 18+ with validate_studio.cjs and Chart-Annotation-Studio index.html.
"""

import argparse
import base64
import collections
import concurrent.futures
import io
import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from PIL import Image, ImageDraw

# Populated automatically (UTF-8 base64) when downloaded from the Chart-Annotation-Studio web UI.
EMBEDDED_PROMPT_B64 = "__EMBEDDED_PROMPT_B64__"
EMBEDDED_TRAINING_PROMPT_B64 = "__EMBEDDED_TRAINING_PROMPT_B64__"

VALID_KINDS = {
    "barv_1", "barv_n", "barh_1", "barh_n",
    "barv_1_error", "barv_n_error", "barh_1_error", "barh_n_error",
    "barv_stack", "barh_stack", "barv_stack_percent", "barh_stack_percent",
    "barv_stack_ratio", "barh_stack_ratio",
    "barv_waterfall_1", "barh_waterfall_1", "barv_waterfall_stack", "barh_waterfall_stack",
    "barline_n", "histogram_line", "scatter_line",
    "line_1", "line_n", "line_smooth_1", "line_smooth_n",
    "scatter_1", "scatter_n", "scatter_category_1", "scatter_category_n", "scatter_bubble_1", "scatter_bubble_n",
    "bubble_qq", "bubble_nq", "bubble_nn", "bubble_n",
    "area_1", "area_n", "area_stack", "area_smooth_1", "area_smooth_n", "area_smooth_stack",
    "histogram_v_1", "histogram_h_1", "histogram_v_n", "histogram_h_n",
    "histogram_v_stack", "histogram_h_stack",
    "heatmap_dd", "heatmap_cc", "heatmap_dc", "heatmap_cd",
    "heatmap_binary", "heatmap_state",
    "pie", "pie_multi_ring",
    "boxplot_v", "boxplot_h", "violin_1", "violin_split", "violin_n",
    "radar_1", "radar_n", "polar_bar_1", "polar_bar_n", "polar_bar_stack",
    "forest_1", "forest_pooled", "forest_grouped", "forest_n",
    "forest_v_1", "forest_v_pooled", "forest_v_grouped", "forest_v_n",
    "mosaic_h", "mosaic_v",
}

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}

SERIES_PALETTE = [
    (0, 115, 255),    # blue
    (0, 175, 80),     # green
    (255, 130, 0),    # orange
    (160, 40, 220),   # purple
    (0, 180, 195),    # cyan
    (225, 40, 145),   # magenta
    (130, 100, 30),   # ochre
    (40, 70, 160),    # navy
]

PRINT_LOCK = threading.Lock()
_HTTP_LOCAL = threading.local()


def _get_http_session(reset: bool = False) -> requests.Session:
    sess = getattr(_HTTP_LOCAL, "session", None)
    if sess is None or reset:
        if sess is not None:
            try:
                sess.close()
            except Exception:
                pass
        sess = requests.Session()
        _HTTP_LOCAL.session = sess
    return sess


def log(msg: str) -> None:
    with PRINT_LOCK:
        print(msg, flush=True)


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)


def resolve_prompt(explicit_path: Optional[str], training_mode: bool = False) -> str:
    candidates: List[Path] = []
    if explicit_path:
        candidates.append(Path(explicit_path))
    here = Path(__file__).resolve().parent
    candidates.extend([
        here.parent.parent / "prompts" / "chart-preannotation-prompt.md",
        Path.cwd() / "prompts" / "chart-preannotation-prompt.md",
        Path.cwd() / "chart-studio-ai-prompt.md",
        here / "chart-studio-ai-prompt.md",
    ])
    base_prompt = None
    for p in candidates:
        if p.is_file():
            base_prompt = p.read_text(encoding="utf-8")
            break
    if training_mode:
        train_candidates = [
            here.parent.parent / "prompts" / "chart-preannotation-training-prompt.md",
            Path.cwd() / "prompts" / "chart-preannotation-training-prompt.md",
        ]
        if base_prompt is not None:
            for tp in train_candidates:
                if tp.is_file():
                    return base_prompt + "\n\n---\n\n" + tp.read_text(encoding="utf-8")
        if EMBEDDED_TRAINING_PROMPT_B64 and "__EMBEDDED_TRAINING_PROMPT_B64__" not in EMBEDDED_TRAINING_PROMPT_B64:
            return base64.b64decode(EMBEDDED_TRAINING_PROMPT_B64).decode("utf-8")
    if base_prompt is not None:
        return base_prompt
    if EMBEDDED_PROMPT_B64 and "__EMBEDDED_PROMPT_B64__" not in EMBEDDED_PROMPT_B64:
        return base64.b64decode(EMBEDDED_PROMPT_B64).decode("utf-8")
    raise FileNotFoundError(
        "Could not locate chart-preannotation-prompt.md. Pass --prompt <path> or download from Chart-Annotation-Studio."
    )


def sample_image_color_at(im: Image.Image, x: float, y: float) -> Optional[str]:
    w, h = im.size
    if w <= 0 or h <= 0:
        return None
    cx = max(0, min(w - 1, int(round(x))))
    cy = max(0, min(h - 1, int(round(y))))
    rgb_im = im.convert("RGB")
    pixels = []
    non_white = []
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            px_x = max(0, min(w - 1, cx + dx))
            px_y = max(0, min(h - 1, cy + dy))
            r, g, b = rgb_im.getpixel((px_x, px_y))
            pixels.append((r, g, b))
            if not (r > 245 and g > 245 and b > 245):
                non_white.append((r, g, b))
    pool = non_white if non_white else pixels
    if not pool:
        return None
    rs = sorted(p[0] for p in pool)
    gs = sorted(p[1] for p in pool)
    bs = sorted(p[2] for p in pool)
    mid = len(pool) // 2
    return f"#{rs[mid]:02x}{gs[mid]:02x}{bs[mid]:02x}"


def enrich_training_colors(img_path: Path, obj: Dict[str, Any]) -> None:
    if not isinstance(obj, dict) or obj.get("supported") is False:
        return
    series = obj.get("series")
    if not isinstance(series, list) or not series:
        return
    if not any(isinstance(s, dict) and s.get("color_px") for s in series):
        return
    try:
        with Image.open(img_path) as im:
            w, h = im.size
            space = obj.get("coord_space") or obj.get("coordSpace") or "norm1000"
            for s in series:
                if not isinstance(s, dict):
                    continue
                cpx = s.get("color_px")
                if not (isinstance(cpx, list) and len(cpx) >= 2):
                    continue
                try:
                    x, y = float(cpx[0]), float(cpx[1])
                except (TypeError, ValueError):
                    continue
                if space == "norm1000":
                    x, y = x * w / 1000.0, y * h / 1000.0
                elif space == "norm1":
                    x, y = x * w, y * h
                sampled = sample_image_color_at(im, x, y)
                if sampled:
                    s["color"] = sampled
                    s["color_sampled"] = True
    except Exception:
        pass


def resolve_validator(explicit_validator: Optional[str], explicit_studio_html: Optional[str]) -> Tuple[Optional[Path], Optional[Path]]:
    here = Path(__file__).resolve().parent
    v_candidates = [Path(explicit_validator)] if explicit_validator else [
        here / "validate_studio.cjs",
        Path.cwd() / "validate_studio.cjs",
        Path.cwd() / "tools" / "preannotate" / "validate_studio.cjs",
    ]
    validator = next((p for p in v_candidates if p.is_file()), None)

    h_candidates = [Path(explicit_studio_html)] if explicit_studio_html else [
        here.parent.parent / "index.html",
        Path.cwd() / "index.html",
        here / "index.html",
    ]
    studio_html = next((p for p in h_candidates if p.is_file()), None)

    if validator and studio_html and shutil.which("node"):
        return validator, studio_html
    return None, None


def detect_mime(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in (".jpg", ".jpeg"):
        return "image/jpeg"
    if ext == ".webp":
        return "image/webp"
    return "image/png"


def encode_image_b64(img_bytes: bytes, mime: str = "image/png") -> str:
    return f"data:{mime};base64,{base64.b64encode(img_bytes).decode('ascii')}"


def call_vlm(
    messages: List[Dict[str, Any]],
    api_base: str,
    api_key: str,
    model: str,
    reasoning_effort: Optional[str] = None,
    temperature: Optional[float] = 0.0,
    max_tokens: int = 24576,
    retries: int = 5,
    timeout_read: int = 240,
) -> Tuple[str, Dict[str, Any], float]:
    if not api_key:
        raise RuntimeError("Missing API key (pass --api-key or set OPENDATALAB_API_KEY / OPENAI_API_KEY)")

    url = f"{api_base.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    if reasoning_effort and reasoning_effort != "none":
        payload["reasoning_effort"] = reasoning_effort
        payload["max_completion_tokens"] = max_tokens
    else:
        payload["max_tokens"] = max_tokens
        if temperature is not None:
            payload["temperature"] = temperature

    last_err = ""
    for attempt in range(retries):
        t0 = time.time()
        try:
            sess = _get_http_session()
            resp = sess.post(url, headers=headers, json=payload, timeout=(30, timeout_read), stream=True)
            if resp.status_code == 200:
                chunks: List[str] = []
                usage: Dict[str, Any] = {}
                # IMPORTANT: Always iterate raw bytes split strictly on b"\n" and decode as UTF-8.
                # requests.iter_lines(decode_unicode=True) defaults to ISO-8859-1 when Content-Type
                # omits charset=utf-8, which both corrupts UTF-8 into mojibake and causes str.splitlines()
                # to split on Latin-1 0x85 (NEL), silently dropping CJK/symbol tokens containing byte 0x85.
                for raw_bytes in resp.iter_lines(decode_unicode=False, delimiter=b"\n"):
                    if not raw_bytes:
                        continue
                    line = raw_bytes.decode("utf-8", errors="replace").strip()
                    if not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        evt = json.loads(data_str)
                    except Exception:
                        continue
                    if evt.get("usage"):
                        usage = evt["usage"]
                    choices = evt.get("choices") or []
                    if choices:
                        delta = choices[0].get("delta") or {}
                        piece = delta.get("content")
                        if piece:
                            chunks.append(piece)
                elapsed = time.time() - t0
                content = "".join(chunks)
                if content.strip():
                    return content, usage, elapsed
                last_err = "Empty streamed content"
            else:
                body_preview = resp.text[:500]
                last_err = f"HTTP {resp.status_code}: {body_preview}"
                # Retry on rate limits and transient gateway/server errors
                if resp.status_code not in (408, 429, 500, 502, 503, 504):
                    raise RuntimeError(last_err)
        except RuntimeError:
            raise
        except Exception as e:
            last_err = str(e)
            _get_http_session(reset=True)

        if attempt + 1 < retries:
            backoff = min(45.0, (2 ** attempt) * 2.0 + random.uniform(0.5, 2.5))
            time.sleep(backoff)

    raise RuntimeError(f"API call failed after {retries} attempts: {last_err}")


def sanitize_latex_json_escapes(s: str) -> str:
    """Safely double lone LaTeX backslashes inside JSON string literals (including \\theta/\\frac/\\beta inside $...$)."""
    out: List[str] = []
    i = 0
    n = len(s)
    in_str = False
    in_math = False
    while i < n:
        ch = s[i]
        if not in_str:
            out.append(ch)
            if ch == '"':
                in_str = True
                in_math = False
            i += 1
            continue
        if ch == '"':
            out.append(ch)
            in_str = False
            in_math = False
            i += 1
            continue
        if ch == '$':
            in_math = not in_math
            out.append(ch)
            i += 1
            continue
        if ch == '\\' and i + 1 < n:
            nxt = s[i + 1]
            if nxt in ('"', '\\', '/'):
                out.append('\\')
                out.append(nxt)
                i += 2
                continue
            if nxt == 'u' and i + 5 < n and all(c in '0123456789abcdefABCDEF' for c in s[i + 2 : i + 6]):
                out.append(s[i : i + 6])
                i += 6
                continue
            if nxt == '$':
                out.append('\\\\$')
                i += 2
                continue
            if nxt in ('b', 'f', 'n', 'r', 't'):
                after = s[i + 2] if i + 2 < n else ''
                if in_math and (nxt in ('b', 'f') or after.isalpha()):
                    out.append('\\\\')
                    i += 1
                    continue
                out.append('\\')
                out.append(nxt)
                i += 2
                continue
            # Invalid JSON escape (e.g. \alpha, \mu, \cdot, \_, \{, \}) -> double the backslash
            out.append('\\\\')
            i += 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def extract_json_object(text: str) -> Dict[str, Any]:
    cleaned = text.strip()
    m = re.match(r"^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$", cleaned, re.IGNORECASE)
    if m:
        cleaned = m.group(1).strip()
    else:
        first = cleaned.find("{")
        last = cleaned.rfind("}")
        if first >= 0 and last > first:
            cleaned = cleaned[first : last + 1]
    cleaned = sanitize_latex_json_escapes(cleaned)
    obj = json.loads(cleaned)
    if not isinstance(obj, dict):
        raise ValueError("Top-level pre-annotation JSON must be an object")
    return obj


def python_fallback_validate(obj: Dict[str, Any]) -> Dict[str, Any]:
    if obj.get("supported") is False:
        return {
            "ok": True,
            "supported": False,
            "reason": str(obj.get("unsupported_reason") or obj.get("reason") or ""),
            "warnings": [],
            "errors": [],
            "validator": "python-fallback",
        }
    kind = str(obj.get("kind") or "").strip()
    errors: List[str] = []
    if not kind:
        errors.append("缺少 kind 字段")
    elif kind not in VALID_KINDS:
        errors.append(f'不支持的图表类型 kind="{kind}"')
    data = obj.get("data")
    rows = len(data) if isinstance(data, list) else (len(data.get("matrix", [])) if isinstance(data, dict) else 0)
    return {
        "ok": len(errors) == 0,
        "supported": True,
        "kind": kind,
        "rows": rows,
        "warnings": [],
        "errors": errors,
        "validator": "python-fallback",
    }


def validate_preannotation(
    json_path: Path,
    obj: Dict[str, Any],
    width: int,
    height: int,
    validator_path: Optional[Path],
    studio_html: Optional[Path],
    rgba_bytes: Optional[bytes] = None,
) -> Dict[str, Any]:
    if validator_path and studio_html:
        rgba_tmp: Optional[Path] = None
        try:
            cmd = ["node", str(validator_path), "--studio-html", str(studio_html)]
            kind_str = str(obj.get("kind") or "").strip()
            if rgba_bytes and kind_str.startswith(("bubble", "heatmap")):
                rgba_tmp = json_path.with_name(f"{json_path.name}.{os.getpid()}.{threading.get_ident()}.rgba")
                rgba_tmp.write_bytes(rgba_bytes)
                cmd.extend(["--rgba-file", str(rgba_tmp)])
            cmd.extend([str(json_path), str(width), str(height)])
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=30,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                res = json.loads(proc.stdout)
                res["validator"] = "studio-node"
                return res
            return {
                "ok": False,
                "stage": "node",
                "error": (proc.stderr or proc.stdout).strip()[:400],
                "validator": "studio-node",
            }
        except Exception as e:
            return {"ok": False, "stage": "node", "error": str(e), "validator": "studio-node"}
        finally:
            if rgba_tmp is not None:
                try:
                    rgba_tmp.unlink()
                except OSError:
                    pass
    return python_fallback_validate(obj)


def to_scalar(val: Any, axis: str, space: str, w: int, h: int, ref_size: Optional[List[float]] = None) -> Optional[float]:
    if val is None:
        return None
    try:
        v = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(v):
        return None
    dim = w if axis == "x" else h
    if space == "norm1000":
        return v * dim / 1000.0
    if space == "norm1":
        return v * dim
    if ref_size and len(ref_size) == 2 and float(ref_size[0]) > 0 and float(ref_size[1]) > 0:
        ref_dim = float(ref_size[0] if axis == "x" else ref_size[1])
        return v * dim / ref_dim
    return v


def to_pixel(pt: Any, space: str, w: int, h: int, ref_size: Optional[List[float]] = None) -> Optional[Tuple[float, float]]:
    if pt is None:
        return None
    try:
        if isinstance(pt, (list, tuple)) and len(pt) >= 2:
            x, y = float(pt[0]), float(pt[1])
        elif isinstance(pt, dict) and "x" in pt and "y" in pt:
            x, y = float(pt["x"]), float(pt["y"])
        else:
            return None
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(x) and math.isfinite(y)):
        return None
    if space == "norm1000":
        return (x * w / 1000.0, y * h / 1000.0)
    if space == "norm1":
        return (x * w, y * h)
    if ref_size and len(ref_size) == 2 and float(ref_size[0]) > 0 and float(ref_size[1]) > 0:
        return (x * w / float(ref_size[0]), y * h / float(ref_size[1]))
    return (x, y)


def has_pixel_measurements(obj: Dict[str, Any]) -> bool:
    if obj.get("supported") is False:
        return False
    if obj.get("axes"):
        return True
    for key in ("radar", "pie", "heatmap", "bubble", "forest", "mosaic"):
        cfg = obj.get(key)
        if isinstance(cfg, dict) and any(
            k.endswith("_px") or k in ("bounds", "references", "color_points")
            for k in cfg.keys()
        ):
            return True
    if obj.get("category_centers") or obj.get("category_interval"):
        return True
    data = obj.get("data")
    if isinstance(data, list):
        px_keys = (
            "px", "start_px", "end_px", "lower_px", "upper_px", "baseline_px",
            "q1_px", "median_px", "q3_px", "outliers_px", "edge_px",
            "bin_start_px", "bin_end_px", "value_px", "value_start_px", "value_end_px",
            "left_px", "right_px",
        )
        for row in data:
            if isinstance(row, dict) and any(k in row for k in px_keys):
                return True
    return False


def draw_crosshair(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    label: str,
    color: Tuple[int, int, int],
    w: int,
    h: int,
    radius: int = 7,
    label_above: bool = False,
) -> None:
    draw.line([(cx - radius - 1, cy), (cx + radius + 1, cy)], fill=(255, 255, 255, 240), width=4)
    draw.line([(cx, cy - radius - 1), (cx, cy + radius + 1)], fill=(255, 255, 255, 240), width=4)
    draw.line([(cx - radius, cy), (cx + radius, cy)], fill=(*color, 255), width=2)
    draw.line([(cx, cy - radius), (cx, cy + radius)], fill=(*color, 255), width=2)
    draw.ellipse([(cx - 3, cy - 3), (cx + 3, cy + 3)], outline=(*color, 255), width=2)
    if label:
        tx = min(max(4, cx + 8), max(4, w - len(label) * 6 - 10))
        ty = min(max(4, cy - 15 if label_above else cy + 6), max(4, h - 16))
        draw.rectangle([tx - 2, ty - 1, tx + len(label) * 6 + 4, ty + 12], fill=(*color, 215))
        draw.text((tx, ty), label, fill=(255, 255, 255, 255))


def draw_dot(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    color: Tuple[int, int, int],
    r: int = 4,
    outline: Tuple[int, int, int] = (0, 0, 0),
) -> None:
    draw.ellipse([(cx - r - 1, cy - r - 1), (cx + r + 1, cy + r + 1)], fill=(255, 255, 255, 235))
    draw.ellipse([(cx - r, cy - r), (cx + r, cy + r)], fill=(*color, 245), outline=(*outline, 255), width=1)


def render_overlay(image_path: Path, obj: Dict[str, Any], out_path: Path, scale: int = 2) -> None:
    """Render comprehensive visual overlay for all Chart-Annotation-Studio chart types."""
    im = Image.open(image_path).convert("RGBA")
    orig_w, orig_h = im.size
    # Cap upscaled dimension so giant images stay fast and crisp
    if max(orig_w, orig_h) >= 1200:
        scale = 1
    W, H = orig_w * scale, orig_h * scale
    canvas = im.resize((W, H), Image.Resampling.NEAREST) if scale != 1 else im.copy()
    draw = ImageDraw.Draw(canvas)

    space = obj.get("coord_space") or obj.get("coordSpace") or "norm1000"
    ref_size = obj.get("image_size")
    kind = str(obj.get("kind") or "")

    series_names: List[str] = []
    for s in obj.get("series") or []:
        if isinstance(s, str):
            series_names.append(s)
        elif isinstance(s, dict) and "name" in s:
            series_names.append(str(s["name"]))

    def series_color(name: Any) -> Tuple[int, int, int]:
        if name is None:
            return SERIES_PALETTE[0]
        sname = str(name)
        if sname in series_names:
            return SERIES_PALETTE[series_names.index(sname) % len(SERIES_PALETTE)]
        return SERIES_PALETTE[0]

    pt_of = lambda p: to_pixel(p, space, W, H, ref_size)

    # 1. Cartesian axis calibration points (RED crosshairs)
    axes = obj.get("axes") or {}
    if isinstance(axes, dict):
        for axis_name in ("x", "y", "r"):
            spec = axes.get(axis_name)
            if not isinstance(spec, dict):
                continue
            for idx, (pkey, vkey) in enumerate([("p1", "v1"), ("p2", "v2")], start=1):
                pt = pt_of(spec.get(pkey) or spec.get(f"point{idx}"))
                if pt:
                    draw_crosshair(
                        draw, pt[0], pt[1],
                        f"{axis_name.upper()}{idx}={spec.get(vkey, '')}",
                        (240, 20, 20), W, H, label_above=(idx == 2),
                    )

    # 2. Radar / Polar calibration (center, ticks, anchor)
    radar = obj.get("radar")
    if isinstance(radar, dict):
        center = pt_of(radar.get("center_px"))
        anchor = pt_of(radar.get("anchor_px"))
        t1 = pt_of(radar.get("tick1_px"))
        t2 = pt_of(radar.get("tick2_px"))
        if center and anchor:
            draw.line([center, anchor], fill=(0, 190, 210, 200), width=2)
        if center and t2:
            draw.line([center, t2], fill=(240, 20, 20, 160), width=1)
        if center:
            draw_crosshair(draw, center[0], center[1], "CENTER", (210, 0, 210), W, H)
        if t1:
            draw_crosshair(draw, t1[0], t1[1], f"T1={radar.get('tick1_val', '')}", (240, 20, 20), W, H)
        if t2:
            draw_crosshair(draw, t2[0], t2[1], f"T2={radar.get('tick2_val', '')}", (240, 20, 20), W, H, label_above=True)
        if anchor:
            draw_crosshair(draw, anchor[0], anchor[1], "ANCHOR", (0, 175, 195), W, H, label_above=True)

    # 3. Pie / Donut / Multi-ring pie center & slice boundaries
    pie = obj.get("pie")
    if isinstance(pie, dict):
        center = pt_of(pie.get("center_px"))
        if center:
            draw_crosshair(draw, center[0], center[1], "CENTER", (240, 20, 20), W, H)
            bounds = pie.get("boundaries_px") or []
            for idx, b in enumerate(bounds):
                bp = pt_of(b)
                if bp:
                    draw.line([center, bp], fill=(0, 115, 255, 230), width=2)
                    draw_crosshair(draw, bp[0], bp[1], f"B{idx}", (0, 115, 255), W, H, radius=5)
            for r_idx, ring in enumerate(pie.get("rings") or []):
                if not isinstance(ring, dict):
                    continue
                rcol = SERIES_PALETTE[r_idx % len(SERIES_PALETTE)]
                for b_idx, b in enumerate(ring.get("boundaries_px") or []):
                    bp = pt_of(b)
                    if bp:
                        draw.line([center, bp], fill=(*rcol, 210), width=2)
                        draw_crosshair(draw, bp[0], bp[1], f"R{r_idx}B{b_idx}", rcol, W, H, radius=4)

    # 4. Heatmap grid corners, mesh, and colorbar points
    heatmap = obj.get("heatmap")
    if isinstance(heatmap, dict):
        corners = heatmap.get("grid_corners_px")
        if isinstance(corners, list) and len(corners) >= 2:
            c1, c2 = pt_of(corners[0]), pt_of(corners[1])
            if c1 and c2:
                x0, x1 = min(c1[0], c2[0]), max(c1[0], c2[0])
                y0, y1 = min(c1[1], c2[1]), max(c1[1], c2[1])
                draw.rectangle([x0, y0, x1, y1], outline=(240, 20, 20, 255), width=2)
                nx = len(heatmap.get("x_labels") or [])
                ny = len(heatmap.get("y_labels") or [])
                if nx > 1 and nx <= 100:
                    for i in range(1, nx):
                        gx = x0 + (x1 - x0) * i / nx
                        draw.line([(gx, y0), (gx, y1)], fill=(0, 175, 255, 140), width=1)
                if ny > 1 and ny <= 100:
                    for j in range(1, ny):
                        gy = y0 + (y1 - y0) * j / ny
                        draw.line([(x0, gy), (x1, gy)], fill=(0, 175, 255, 140), width=1)
                draw_crosshair(draw, x0, y0, "G1", (240, 20, 20), W, H, radius=5)
                draw_crosshair(draw, x1, y1, "G2", (240, 20, 20), W, H, radius=5)
        for idx, cp in enumerate(heatmap.get("color_points") or []):
            if isinstance(cp, dict):
                p = pt_of(cp.get("px"))
                if p:
                    draw_crosshair(draw, p[0], p[1], f"C{idx}={cp.get('value', '')}", (220, 120, 0), W, H, radius=5)

    # 5. Bubble bounds & reference circles
    bubble = obj.get("bubble")
    if isinstance(bubble, dict):
        bounds = bubble.get("bounds")
        if isinstance(bounds, list) and len(bounds) >= 2:
            b1, b2 = pt_of(bounds[0]), pt_of(bounds[1])
            if b1 and b2:
                draw.rectangle([min(b1[0], b2[0]), min(b1[1], b2[1]), max(b1[0], b2[0]), max(b1[1], b2[1])],
                               outline=(210, 0, 210, 220), width=2)
        for idx, ref in enumerate(bubble.get("references") or []):
            if isinstance(ref, dict):
                c = pt_of(ref.get("center"))
                e = pt_of(ref.get("edge"))
                if c and e:
                    rad = math.hypot(e[0] - c[0], e[1] - c[1])
                    draw.ellipse([c[0] - rad, c[1] - rad, c[0] + rad, c[1] + rad], outline=(210, 0, 210, 240), width=2)
                    draw_crosshair(draw, c[0], c[1], f"REF={ref.get('value', '')}", (210, 0, 210), W, H, radius=4)
        bcolor = bubble.get("color")
        if isinstance(bcolor, dict):
            cbounds = bcolor.get("bounds")
            if isinstance(cbounds, list) and len(cbounds) >= 2:
                cb1, cb2 = pt_of(cbounds[0]), pt_of(cbounds[1])
                if cb1 and cb2:
                    draw.rectangle([min(cb1[0], cb2[0]), min(cb1[1], cb2[1]), max(cb1[0], cb2[0]), max(cb1[1], cb2[1])],
                                   outline=(220, 120, 0, 230), width=2)
            for idx, anc in enumerate(bcolor.get("anchors") or []):
                if isinstance(anc, dict):
                    ap = pt_of(anc.get("px"))
                    if ap:
                        draw_crosshair(draw, ap[0], ap[1], f"C{idx}={anc.get('value', '')}", (220, 120, 0), W, H, radius=4)

    # 6. Forest reference vertical lines
    forest = obj.get("forest")
    if isinstance(forest, dict):
        for idx, ref in enumerate(forest.get("references") or []):
            if isinstance(ref, dict):
                rp = pt_of(ref.get("px"))
                if rp:
                    draw.line([(rp[0], 0), (rp[0], H)], fill=(210, 0, 210, 160), width=1)
                    draw_crosshair(draw, rp[0], rp[1], f"REF={ref.get('value', '')}", (210, 0, 210), W, H, radius=5)

    # 7. Mosaic bounds & splits
    mosaic = obj.get("mosaic")
    if isinstance(mosaic, dict):
        bounds = mosaic.get("bounds_px")
        if isinstance(bounds, list) and len(bounds) >= 2:
            b1, b2 = pt_of(bounds[0]), pt_of(bounds[1])
            if b1 and b2:
                draw.rectangle([min(b1[0], b2[0]), min(b1[1], b2[1]), max(b1[0], b2[0]), max(b1[1], b2[1])],
                               outline=(240, 20, 20, 240), width=2)
        for idx, sp in enumerate(mosaic.get("primary_splits_px") or []):
            p = pt_of(sp)
            if p:
                draw_crosshair(draw, p[0], p[1], f"P{idx}", (0, 115, 255), W, H, radius=5)
        sec = mosaic.get("secondary_splits_px")
        if isinstance(sec, dict):
            for grp, pts in sec.items():
                for sp in (pts or []):
                    p = pt_of(sp)
                    if p:
                        draw_dot(draw, p[0], p[1], (0, 175, 80), r=4)

    # 7b. Violin category centers / interval & contour outlines (left_px / right_px)
    if kind.startswith("violin"):
        horiz_violin = str(obj.get("orientation") or "").lower() == "horizontal"
        cat_axis = "y" if horiz_violin else "x"
        cats_list = [str(c) for c in (obj.get("categories") or [])]
        centers_raw = obj.get("category_centers")
        interval_raw = obj.get("category_interval")
        if isinstance(centers_raw, list):
            for idx, c_raw in enumerate(centers_raw):
                cp = to_scalar(c_raw, cat_axis, space, W, H, ref_size)
                if cp is not None:
                    if horiz_violin:
                        draw.line([(0, cp), (W, cp)], fill=(210, 0, 210, 110), width=1)
                        draw_crosshair(draw, min(W - 24, max(24, W * 0.92)), cp, f"C{idx}", (210, 0, 210), W, H, radius=4)
                    else:
                        draw.line([(cp, 0), (cp, H)], fill=(210, 0, 210, 110), width=1)
                        draw_crosshair(draw, cp, min(H - 20, max(16, H * 0.08)), f"C{idx}", (210, 0, 210), W, H, radius=4)
        elif isinstance(interval_raw, list) and len(interval_raw) == 2:
            for idx, b_raw in enumerate(interval_raw):
                bp = to_scalar(b_raw, cat_axis, space, W, H, ref_size)
                if bp is not None:
                    if horiz_violin:
                        draw.line([(0, bp), (W, bp)], fill=(210, 0, 210, 130), width=1)
                        draw_crosshair(draw, min(W - 24, max(24, W * 0.92)), bp, f"I{idx}", (210, 0, 210), W, H, radius=4)
                    else:
                        draw.line([(bp, 0), (bp, H)], fill=(210, 0, 210, 130), width=1)
                        draw_crosshair(draw, bp, min(H - 20, max(16, H * 0.08)), f"I{idx}", (210, 0, 210), W, H, radius=4)

        violin_groups: Dict[Tuple[Any, Any], List[Tuple[Tuple[float, float], Tuple[float, float], Tuple[int, int, int]]]] = collections.defaultdict(list)
        for row in (obj.get("data") or []):
            if not isinstance(row, dict):
                continue
            lp = pt_of(row.get("left_px"))
            rp = pt_of(row.get("right_px"))
            if not (lp and rp):
                continue
            cat_id = row.get("category_index") if row.get("category_index") is not None else str(row.get("category") or "")
            ser_id = row.get("series_index") if row.get("series_index") is not None else str(row.get("series") or "")
            if kind == "violin_1":
                c_idx = row.get("category_index")
                if not isinstance(c_idx, int):
                    cname = str(row.get("category") or "")
                    c_idx = cats_list.index(cname) if cname in cats_list else 0
                vcol = SERIES_PALETTE[c_idx % len(SERIES_PALETTE)]
            else:
                vcol = series_color(row.get("series"))
            violin_groups[(cat_id, ser_id)].append((lp, rp, vcol))

        for _, pts_lr in violin_groups.items():
            # Sort along value axis (Y for vertical, X for horizontal) so left/right polylines trace smoothly
            pts_sorted = sorted(pts_lr, key=lambda item: (item[0][0] + item[1][0]) / 2.0 if horiz_violin else (item[0][1] + item[1][1]) / 2.0)
            vcol = pts_sorted[0][2]
            left_poly = [item[0] for item in pts_sorted]
            right_poly = [item[1] for item in pts_sorted]
            for lp, rp, _ in pts_sorted:
                draw.line([lp, rp], fill=(*vcol, 95), width=1)
            if len(left_poly) >= 2:
                draw.line(left_poly, fill=(*vcol, 225), width=2)
            if len(right_poly) >= 2:
                draw.line(right_poly, fill=(*vcol, 225), width=2)
            for lp, rp, _ in pts_sorted:
                draw_dot(draw, lp[0], lp[1], vcol, r=3)
                draw_dot(draw, rp[0], rp[1], vcol, r=3)

    # 8. Data rows (bars, lines, curves, scatter, bubble, area, stack, errorbar, boxplot, histogram, radar, forest)
    data = obj.get("data")
    if kind in ("histogram_line", "scatter_line"):
        base = "points" if kind == "scatter_line" else "bars"
        data = (obj.get(base) or {}).get("data") or []
        for row in (obj.get("lines") or {}).get("data") or []:
            pt = pt_of(row.get("px"))
            if pt:
                draw_dot(draw, pt[0], pt[1], series_color(row.get("series")), r=4)
    if isinstance(data, list):
        # Light polylines for line/smooth charts so path drift is immediately visible
        if kind.startswith("line"):
            by_series: Dict[str, List[Tuple[float, float]]] = collections.defaultdict(list)
            for row in data:
                if isinstance(row, dict):
                    pt = pt_of(row.get("px"))
                    if pt:
                        by_series[str(row.get("series") or "")].append(pt)
            for sname, pts in by_series.items():
                if len(pts) >= 2:
                    col = series_color(sname if sname else None)
                    draw.line(pts, fill=(*col, 160), width=2)

        for row in data:
            if not isinstance(row, dict):
                continue
            col = series_color(row.get("series"))

            # Boxplot five-number summary + outliers
            if kind.startswith("boxplot"):
                lo = pt_of(row.get("lower_px"))
                q1 = pt_of(row.get("q1_px"))
                med = pt_of(row.get("median_px"))
                q3 = pt_of(row.get("q3_px"))
                hi = pt_of(row.get("upper_px"))
                is_h = kind == "boxplot_h"
                if lo and hi:
                    draw.line([lo, hi], fill=(*col, 220), width=2)
                if q1 and q3:
                    if is_h:
                        y_mid = (q1[1] + q3[1]) / 2
                        draw.rectangle([min(q1[0], q3[0]), y_mid - 6, max(q1[0], q3[0]), y_mid + 6], outline=(*col, 255), width=2)
                    else:
                        x_mid = (q1[0] + q3[0]) / 2
                        draw.rectangle([x_mid - 6, min(q1[1], q3[1]), x_mid + 6, max(q1[1], q3[1])], outline=(*col, 255), width=2)
                for pt in (lo, q1, q3, hi):
                    if pt:
                        draw_dot(draw, pt[0], pt[1], col, r=3)
                if med:
                    draw_dot(draw, med[0], med[1], (255, 200, 0), r=5, outline=(200, 0, 0))
                for out_pt in (row.get("outliers_px") or []):
                    op = pt_of(out_pt)
                    if op:
                        draw_dot(draw, op[0], op[1], (225, 40, 145), r=4)
                continue

            # Histogram bin boundaries + height
            if kind.startswith("histogram"):
                bs = pt_of(row.get("bin_start_px"))
                be = pt_of(row.get("bin_end_px"))
                vp = pt_of(row.get("value_px"))
                vs = pt_of(row.get("value_start_px"))
                ve = pt_of(row.get("value_end_px"))
                for pt in (bs, be):
                    if pt:
                        draw_dot(draw, pt[0], pt[1], (255, 130, 0), r=3)
                if vp:
                    draw_dot(draw, vp[0], vp[1], col, r=4)
                if vs and ve:
                    draw.line([vs, ve], fill=(*col, 220), width=2)
                    draw_dot(draw, vs[0], vs[1], col, r=3)
                    draw_dot(draw, ve[0], ve[1], col, r=4)
                continue

            # Error bars / Forest CI
            lo = pt_of(row.get("lower_px"))
            hi = pt_of(row.get("upper_px"))
            if lo and hi:
                draw.line([lo, hi], fill=(*col, 230), width=2)
                horiz = abs(lo[0] - hi[0]) > abs(lo[1] - hi[1])
                for ep in (lo, hi):
                    if horiz:
                        draw.line([(ep[0], ep[1] - 5), (ep[0], ep[1] + 5)], fill=(*col, 255), width=2)
                    else:
                        draw.line([(ep[0] - 5, ep[1]), (ep[0] + 5, ep[1])], fill=(*col, 255), width=2)

            # Area upper/baseline or Stack start/end
            st = pt_of(row.get("start_px") or row.get("baseline_px"))
            ed = pt_of(row.get("end_px") or (row.get("upper_px") if kind.startswith("area") else None))
            if st and ed:
                draw.line([st, ed], fill=(*col, 210), width=2)
                draw_dot(draw, st[0], st[1], col, r=3)
                draw_dot(draw, ed[0], ed[1], col, r=4)

            # Primary point + optional bubble edge
            pt = pt_of(row.get("px"))
            if pt:
                edge = pt_of(row.get("edge_px"))
                if edge:
                    rad = math.hypot(edge[0] - pt[0], edge[1] - pt[1])
                    draw.ellipse([pt[0] - rad, pt[1] - rad, pt[0] + rad, pt[1] + rad], outline=(*col, 220), width=2)
                draw_dot(draw, pt[0], pt[1], col, r=4)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path)


def make_side_by_side(l0_path: Path, l1_path: Path, out_path: Path) -> None:
    im0 = Image.open(l0_path).convert("RGB")
    im1 = Image.open(l1_path).convert("RGB")
    header = 32
    gap = 12
    W = im0.width + im1.width + gap
    H = max(im0.height, im1.height) + header
    comp = Image.new("RGB", (W, H), (245, 245, 245))
    draw = ImageDraw.Draw(comp)
    draw.text((10, 8), "Level 0 (One-shot + Studio Check)", fill=(20, 20, 20))
    draw.text((im0.width + gap + 10, 8), "Level 1 (+1 Round Visual Self-Check)", fill=(20, 20, 20))
    comp.paste(im0, (0, header))
    comp.paste(im1, (im0.width + gap, header))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    comp.save(out_path)


def extract_cost(usage: Dict[str, Any]) -> float:
    cash = usage.get("usage_cash")
    if isinstance(cash, dict) and "total_cash" in cash:
        try:
            return float(cash["total_cash"])
        except (TypeError, ValueError):
            return 0.0
    return 0.0


def process_single_image(
    img_path: Path,
    system_prompt: str,
    out_dir: Path,
    args: argparse.Namespace,
    validator_path: Optional[Path],
    studio_html: Optional[Path],
    index: int,
    total: int,
) -> Dict[str, Any]:
    stem = img_path.stem
    l0_json = out_dir / "l0" / f"{stem}.json"
    l1_json = out_dir / "l1" / f"{stem}.json"
    final_json = out_dir / "final" / f"{stem}.json"
    meta_json = out_dir / "meta" / f"{stem}.meta.json"
    l0_ov = out_dir / "overlays" / f"{stem}_l0.png"
    l1_ov = out_dir / "overlays" / f"{stem}_l1.png"
    cmp_ov = out_dir / "overlays" / f"{stem}_compare.png"

    img_bytes = img_path.read_bytes()
    mime = detect_mime(img_path)
    with Image.open(io.BytesIO(img_bytes)) as im:
        w, h = im.size
    rgba_cache: Dict[str, bytes] = {}

    def get_rgba_bytes() -> bytes:
        if "buf" not in rgba_cache:
            with Image.open(io.BytesIO(img_bytes)) as im_rgba:
                rgba_cache["buf"] = im_rgba.convert("RGBA").tobytes()
        return rgba_cache["buf"]

    # Resume check: reuse already-completed valid result
    if args.resume and final_json.is_file() and meta_json.is_file():
        try:
            prev_meta = json.loads(meta_json.read_text(encoding="utf-8"))
            if prev_meta.get("final_ok") and prev_meta.get("mode") == args.mode:
                log(f"[{index}/{total}] ↷ SKIP (cached) {img_path.name} -> {prev_meta.get('kind') or 'unsupported'}")
                return prev_meta
        except Exception:
            pass

    data_url = encode_image_b64(img_bytes, mime)
    l0_messages = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": [
                {
                    "type": "text",
                    "text": (
                        f"请对这张科学图表进行 Chart-Annotation-Studio 预标注。"
                        f"原图尺寸为 {w}x{h}，请严格使用 coord_space=\"norm1000\"（[0, 1000] 归一化坐标），"
                        f"不要输出解释文字，仅输出合法的 JSON 对象。"
                    ),
                },
                {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
            ],
        },
    ]

    total_cost = 0.0
    total_time = 0.0
    total_tokens = 0
    reasoning_tokens = 0
    l0_repaired = False

    def add_usage(u: Dict[str, Any], dt: float) -> None:
        nonlocal total_cost, total_time, total_tokens, reasoning_tokens
        total_cost += extract_cost(u)
        total_time += dt
        total_tokens += int(u.get("total_tokens", 0) or 0)
        ctd = u.get("completion_tokens_details") or {}
        reasoning_tokens += int(ctd.get("reasoning_tokens", 0) or 0)

    # ---------- Level 0 ----------
    raw_text, usage, dt = call_vlm(
        l0_messages,
        api_base=args.api_base,
        api_key=args.api_key,
        model=args.model,
        reasoning_effort=args.reasoning_effort,
        temperature=args.temperature,
        max_tokens=args.max_tokens,
        retries=args.retries,
    )
    add_usage(usage, dt)

    obj0: Optional[Dict[str, Any]] = None
    val0: Dict[str, Any] = {"ok": False, "error": "unparsed"}
    try:
        obj0 = extract_json_object(raw_text)
        obj0["image"] = img_path.name
        obj0["model"] = args.model
        atomic_write_text(l0_json, json.dumps(obj0, ensure_ascii=False, indent=2))
        val0 = validate_preannotation(
            l0_json, obj0, w, h, validator_path, studio_html,
            rgba_bytes=get_rgba_bytes() if str(obj0.get("kind") or "").startswith(("bubble", "heatmap")) else None,
        )
    except Exception as e:
        val0 = {"ok": False, "stage": "parse", "error": str(e)}

    # 1x deterministic schema repair if L0 validation failed
    if not val0.get("ok"):
        l0_repaired = True
        err_msg = val0.get("error") or "; ".join((val0.get("errors") or [])[:8])
        repair_messages = l0_messages + [
            {"role": "assistant", "content": raw_text},
            {
                "role": "user",
                "content": (
                    f"Chart-Annotation-Studio 离线校验失败，错误信息：{err_msg}\n"
                    f"请严格修复上述错误并仅输出修复后的完整合法 JSON（文本字段中的数学公式/上下标/希腊字母统一使用 $...$ LaTeX 且反斜杠双写为 \\\\）。"
                    f"注意：如果原图本身属于平台不支持的图表类型（如多子图、3D柱图/曲面/散点、缺失数值标签的3D饼图、等高线图、闭合回环相平面、断轴图、无刻度定性示意图等；特例：所有扇区均印有数值标签的3D饼图应按2D pie标注），"
                    f"请不要强行标注，直接输出 supported: false 的标准 JSON。"
                ),
            },
        ]
        raw_text2, usage2, dt2 = call_vlm(
            repair_messages,
            api_base=args.api_base,
            api_key=args.api_key,
            model=args.model,
            reasoning_effort=args.reasoning_effort,
            temperature=args.temperature,
            max_tokens=args.max_tokens,
            retries=args.retries,
        )
        add_usage(usage2, dt2)
        try:
            obj0 = extract_json_object(raw_text2)
            obj0["image"] = img_path.name
            obj0["model"] = args.model
            atomic_write_text(l0_json, json.dumps(obj0, ensure_ascii=False, indent=2))
            val0 = validate_preannotation(
                l0_json, obj0, w, h, validator_path, studio_html,
                rgba_bytes=get_rgba_bytes() if str(obj0.get("kind") or "").startswith(("bubble", "heatmap")) else None,
            )
        except Exception as e:
            val0 = {"ok": False, "stage": "repair_parse", "error": str(e)}

    l0_time = round(total_time, 2)
    l0_cost = round(total_cost, 6)

    # Render L0 overlay if we have a parsed supported object
    has_l0_overlay = False
    if obj0 and obj0.get("supported") is not False and (args.mode == "l1" or args.save_overlays):
        render_overlay(img_path, obj0, l0_ov)
        has_l0_overlay = True

    final_obj = obj0
    final_val = val0
    l1_ran = False
    l1_fallback = False

    # ---------- Level 1 (Visual Self-Check) ----------
    if args.mode == "l1" and obj0 and val0.get("ok") and has_pixel_measurements(obj0) and has_l0_overlay:
        l1_ran = True
        overlay_url = encode_image_b64(l0_ov.read_bytes(), "image/png")
        refine_prompt = (
            "下面提供了两张图：\n"
            "图 1 是原始科学图表；\n"
            "图 2 是你上一轮预标注结果叠加在原图上的可视化图（其中【红色十字架】标注坐标轴/雷达刻度/热力网格角点/饼图圆心，"
            "【品红十字架】标注雷达圆心或参考线，【彩色圆点/连线/箱体/误差棒/射线】标注数据元素与边界）。\n\n"
            "请你仔细比对图 2 中的叠加标记与图 1 原图真实图形元素，执行一次高精度视觉纠偏：\n"
            "1. 检查所有校准点（坐标轴 X1/X2/Y1/Y2/R1/R2 刻度交点、雷达圆心与径向刻度、饼图圆心与分界线、热力图网格边框与色标采样点、小提琴类别中心线）是否像素级对齐。\n"
            "2. 检查每个数据点、柱顶中心、误差棒上下端帽、堆叠交界、箱线五数（lower/q1/median/q3/upper 及离群点）、小提琴左右轮廓采样点（left_px/right_px）、折线/平滑曲线路径是否紧贴原图图形。\n"
            "3. 检查是否有漏标的数据点/系列，或误标了显著性星号/字母/图例等非数据元素。\n"
            "4. 基于上一轮 JSON 修正所有偏移坐标与遗漏项，保持原图已印有数字标签的字段不添加像素坐标，保持文本与标签字段中的数学公式/上下标/希腊字母统一用 $...$ LaTeX 表示（JSON 内反斜杠双写为 \\\\），仅输出修正后的完整合法 JSON（coord_space=\"norm1000\"）。\n\n"
            f"上一轮 JSON：\n```json\n{json.dumps(obj0, ensure_ascii=False)}\n```"
        )
        l1_messages = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": refine_prompt},
                    {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
                    {"type": "image_url", "image_url": {"url": overlay_url, "detail": "high"}},
                ],
            },
        ]
        raw_l1, usage_l1, dt_l1 = call_vlm(
            l1_messages,
            api_base=args.api_base,
            api_key=args.api_key,
            model=args.model,
            reasoning_effort=args.reasoning_effort,
            temperature=args.temperature,
            max_tokens=args.max_tokens,
            retries=args.retries,
        )
        add_usage(usage_l1, dt_l1)
        try:
            obj1 = extract_json_object(raw_l1)
            obj1["image"] = img_path.name
            obj1["model"] = f"{args.model}+l1"
            atomic_write_text(l1_json, json.dumps(obj1, ensure_ascii=False, indent=2))
            val1 = validate_preannotation(
                l1_json, obj1, w, h, validator_path, studio_html,
                rgba_bytes=get_rgba_bytes() if str(obj1.get("kind") or "").startswith(("bubble", "heatmap")) else None,
            )
        except Exception as e:
            obj1 = None
            val1 = {"ok": False, "stage": "l1_parse", "error": str(e)}

        if obj1 and val1.get("ok"):
            final_obj = obj1
            final_val = val1
            if args.save_overlays and obj1.get("supported") is not False:
                render_overlay(img_path, obj1, l1_ov)
                make_side_by_side(l0_ov, l1_ov, cmp_ov)
        else:
            l1_fallback = True
            # Keep L0 as final safe output

    if final_obj:
        if getattr(args, "training_mode", False):
            enrich_training_colors(img_path, final_obj)
        atomic_write_text(final_json, json.dumps(final_obj, ensure_ascii=False, indent=2))

    # Clean temporary overlay if --no-save-overlays was requested
    if not args.save_overlays and l0_ov.exists():
        try:
            l0_ov.unlink()
        except OSError:
            pass

    meta = {
        "image": img_path.name,
        "size": [w, h],
        "mode": args.mode,
        "model": args.model,
        "reasoning_effort": args.reasoning_effort,
        "l0_ok": bool(val0.get("ok")),
        "l0_repaired": l0_repaired,
        "l1_ran": l1_ran,
        "l1_fallback": l1_fallback,
        "final_ok": bool(final_val.get("ok")),
        "supported": final_val.get("supported"),
        "kind": final_val.get("kind"),
        "rows": final_val.get("rows"),
        "reason": final_val.get("reason", ""),
        "warnings": final_val.get("warnings") or [],
        "errors": final_val.get("errors") or ([final_val["error"]] if final_val.get("error") else []),
        "l0_time_s": l0_time,
        "total_time_s": round(total_time, 2),
        "tokens": total_tokens,
        "reasoning_tokens": reasoning_tokens,
        "l0_cost_usd": l0_cost,
        "total_cost_usd": round(total_cost, 6),
    }
    atomic_write_text(meta_json, json.dumps(meta, ensure_ascii=False, indent=2))

    status_tag = "✓" if meta["final_ok"] else "✗"
    kind_tag = meta["kind"] if meta["supported"] is not False else f"UNSUP({meta['reason'][:28]})"
    l1_tag = "L1" if (l1_ran and not l1_fallback) else ("L1->L0" if l1_fallback else "L0")
    log(
        f"[{index}/{total}] {status_tag} {img_path.name} | {kind_tag} rows={meta['rows']} | "
        f"{l1_tag} | {meta['total_time_s']}s | tok={meta['tokens']} (r={meta['reasoning_tokens']}) | ${meta['total_cost_usd']}"
    )
    return meta


def write_outputs(out_dir: Path, results: List[Dict[str, Any]], args: argparse.Namespace) -> None:
    final_items: List[Dict[str, Any]] = []
    errors_list: List[Dict[str, Any]] = []
    kind_counts: collections.Counter = collections.Counter()
    unsupported_count = 0
    supported_count = 0
    ok_count = 0
    l1_ran_count = 0
    l1_fallback_count = 0
    total_cost = 0.0
    total_tokens = 0
    total_reasoning_tokens = 0
    warn_images = 0

    for meta in sorted(results, key=lambda r: r.get("image", "")):
        total_cost += float(meta.get("total_cost_usd") or 0.0)
        total_tokens += int(meta.get("tokens") or 0)
        total_reasoning_tokens += int(meta.get("reasoning_tokens") or 0)
        if meta.get("l1_ran"):
            l1_ran_count += 1
        if meta.get("l1_fallback"):
            l1_fallback_count += 1
        if meta.get("warnings"):
            warn_images += 1
        if meta.get("final_ok"):
            ok_count += 1
            if meta.get("supported") is False:
                unsupported_count += 1
            else:
                supported_count += 1
                kind_counts[meta.get("kind") or "unknown"] += 1
            stem = Path(meta["image"]).stem
            fjson = out_dir / "final" / f"{stem}.json"
            if fjson.is_file():
                try:
                    final_items.append(json.loads(fjson.read_text(encoding="utf-8")))
                except Exception:
                    pass
        else:
            errors_list.append(meta)

    batch_payload = {
        "format": "chart-studio-preannotation-batch",
        "version": 1,
        "model": args.model,
        "mode": args.mode,
        "reasoning_effort": args.reasoning_effort,
        "items": final_items,
    }
    atomic_write_text(out_dir / "batch_preannotations.json", json.dumps(batch_payload, ensure_ascii=False, indent=2))
    atomic_write_text(out_dir / "errors.json", json.dumps(errors_list, ensure_ascii=False, indent=2))

    summary = {
        "total": len(results),
        "ok": ok_count,
        "failed": len(errors_list),
        "supported": supported_count,
        "unsupported": unsupported_count,
        "l1_ran": l1_ran_count,
        "l1_fallback": l1_fallback_count,
        "images_with_warnings": warn_images,
        "kind_distribution": dict(kind_counts.most_common()),
        "total_tokens": total_tokens,
        "total_reasoning_tokens": total_reasoning_tokens,
        "total_cost_usd": round(total_cost, 4),
        "model": args.model,
        "mode": args.mode,
        "reasoning_effort": args.reasoning_effort,
        "workers": args.workers,
        "results": sorted(results, key=lambda r: r.get("image", "")),
    }
    atomic_write_text(out_dir / "summary.json", json.dumps(summary, ensure_ascii=False, indent=2))

    md_lines = [
        "# Chart-Annotation-Studio 批量预标注报告",
        "",
        f"- **模型**：`{args.model}`（模式：`{args.mode}`，思考强度：`{args.reasoning_effort}`，并发：`{args.workers}`）",
        f"- **总计**：{len(results)} 张 | **校验通过**：{ok_count} 张 | **失败**：{len(errors_list)} 张",
        f"- **支持图表**：{supported_count} 张 | **不支持跳过 (`supported: false`)**：{unsupported_count} 张",
        f"- **L1 视觉纠偏触发**：{l1_ran_count} 张（回退 L0：{l1_fallback_count} 张） | **带平台警告**：{warn_images} 张",
        f"- **Token 统计**：总计 `{total_tokens:,}`（思考 `{total_reasoning_tokens:,}`） | **总费用**：`${total_cost:.4f}`",
        "",
        "## 图表类型分布 (`kind`)",
        "",
        "| 图表类型 (`kind`) | 数量 |",
        "| :--- | ---: |",
    ]
    for k, cnt in kind_counts.most_common():
        md_lines.append(f"| `{k}` | {cnt} |")
    if errors_list:
        md_lines.extend(["", "## 失败样本清单", ""])
        for e in errors_list:
            err_txt = "; ".join(e.get("errors") or [e.get("error", "unknown")])[:180]
            md_lines.append(f"- `{e.get('image')}`: {err_txt}")
    atomic_write_text(out_dir / "summary.md", "\n".join(md_lines) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Chart-Annotation-Studio Batch AI Pre-Annotation Tool (L0 + L1 Visual Self-Check)"
    )
    parser.add_argument("--input-dir", required=True, help="Directory containing chart images (PNG/JPG/WebP)")
    parser.add_argument("--output-dir", required=True, help="Output directory for JSONs, overlays, and batch_preannotations.json")
    parser.add_argument("--files", nargs="*", help="Optional subset of filenames inside --input-dir")
    parser.add_argument("--mode", choices=["l0", "l1"], default="l1", help="l0=one-shot+validate, l1=+1-round visual self-check (default: l1)")
    parser.add_argument("--training-mode", action="store_true", help="Enable Training Mode (Precision) to extract visual styling (colors, grid, legend, domains, reference lines)")
    parser.add_argument("--model", default=os.environ.get("CHART_STUDIO_MODEL", "gpt-6.2-sol-azure"), help="Model ID")
    parser.add_argument("--api-base", default=os.environ.get("OPENDATALAB_API_BASE") or os.environ.get("OPENAI_BASE_URL", "https://free-router.opendatalab.com/v1"), help="OpenAI-compatible API base URL")
    parser.add_argument("--api-key", default=os.environ.get("OPENDATALAB_API_KEY") or os.environ.get("OPENAI_API_KEY", ""), help="API key (prefer env var OPENDATALAB_API_KEY or OPENAI_API_KEY)")
    parser.add_argument("--reasoning-effort", choices=["none", "low", "medium", "high"], default="high", help="Reasoning effort for reasoning-capable models (default: high)")
    parser.add_argument("--temperature", type=float, default=0.0, help="Sampling temperature (ignored when reasoning-effort != none)")
    parser.add_argument("--max-tokens", type=int, default=24576, help="Max completion tokens per call (default: 24576)")
    parser.add_argument("--workers", type=int, default=8, help="Concurrent worker threads (default: 8)")
    parser.add_argument("--retries", type=int, default=5, help="Retries per API call (default: 5)")
    parser.add_argument("--prompt", default=None, help="Path to chart-preannotation-prompt.md")
    parser.add_argument("--validator", default=None, help="Path to validate_studio.cjs")
    parser.add_argument("--studio-html", default=None, help="Path to Chart-Annotation-Studio index.html")
    parser.add_argument("--no-resume", dest="resume", action="store_false", help="Overwrite existing completed outputs")
    parser.add_argument("--no-save-overlays", dest="save_overlays", action="store_false", help="Do not keep overlay comparison PNGs on disk")
    parser.set_defaults(resume=True, save_overlays=True)
    args = parser.parse_args()

    in_dir = Path(args.input_dir)
    out_dir = Path(args.output_dir)
    for sub in ("l0", "l1", "final", "meta"):
        (out_dir / sub).mkdir(parents=True, exist_ok=True)
    if args.save_overlays or args.mode == "l1":
        (out_dir / "overlays").mkdir(parents=True, exist_ok=True)

    system_prompt = resolve_prompt(args.prompt, training_mode=args.training_mode)
    validator_path, studio_html = resolve_validator(args.validator, args.studio_html)
    log(
        f"Chart-Annotation-Studio Pre-Annotator | mode={args.mode} model={args.model} "
        f"reasoning={args.reasoning_effort} workers={args.workers} "
        f"validator={'studio-node' if validator_path else 'python-fallback'}"
    )

    if args.files:
        targets = [in_dir / f for f in args.files]
    else:
        targets = sorted(p for p in in_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS)

    total = len(targets)
    if not total:
        log("No images found in " + str(in_dir))
        sys.exit(1)

    t_start = time.time()
    results: List[Dict[str, Any]] = []

    def worker(idx_and_path: Tuple[int, Path]) -> Dict[str, Any]:
        idx, path = idx_and_path
        try:
            return process_single_image(path, system_prompt, out_dir, args, validator_path, studio_html, idx, total)
        except Exception as e:
            log(f"[{idx}/{total}] ✗ EXCEPTION {path.name}: {e}")
            return {
                "image": path.name,
                "mode": args.mode,
                "final_ok": False,
                "errors": [str(e)],
                "total_time_s": 0,
                "tokens": 0,
                "total_cost_usd": 0.0,
            }

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for res in pool.map(worker, enumerate(targets, start=1)):
            results.append(res)

    write_outputs(out_dir, results, args)
    elapsed_all = round(time.time() - t_start, 1)
    ok_n = sum(1 for r in results if r.get("final_ok"))
    log(
        f"\nCompleted {total} charts in {elapsed_all}s | OK: {ok_n}/{total} | "
        f"Batch JSON: {out_dir / 'batch_preannotations.json'} | Summary: {out_dir / 'summary.md'}"
    )


if __name__ == "__main__":
    main()
