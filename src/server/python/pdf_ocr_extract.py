#!/usr/bin/env python3
"""
PDF & Scanned Document OCR extraction worker for Mark't Down (`pdf_ocr_adapter`).
Uses `marker-pdf` (PdfConverter) when available, and seamlessly falls back to
PyMuPDF (`pymupdf4llm` / `pymupdf`) + Tesseract OCR (`pytesseract`) for lightweight
containers without PyTorch.
Outputs JSON on stdout; diagnostics go to stderr.
"""

import argparse
import importlib.util
import io
import json
import os
import re
import sys
from typing import List


def strip_page_numbers(md_text: str) -> str:
    cleaned_lines: List[str] = []
    for line in md_text.splitlines():
        trimmed = line.strip()
        # Drop isolated page numbers or running "Page X of Y" artifacts
        if re.match(r"^(?:page\s+\d+(?:\s+of\s+\d+)?|\d{1,4})$", trimmed, flags=re.IGNORECASE):
            continue
        cleaned_lines.append(line)
    text = "\n".join(cleaned_lines)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def try_marker_pdf(file_path: str, images_dir: str) -> dict | None:
    if importlib.util.find_spec("marker") is None:
        return None
    try:
        from marker.converters.pdf import PdfConverter
        from marker.models import create_model_dict
        from marker.output import text_from_rendered
        from PIL import Image

        converter = PdfConverter(artifact_dict=create_model_dict())
        rendered = converter(file_path)
        md_text, _, marker_images = text_from_rendered(rendered)

        os.makedirs(images_dir, exist_ok=True)
        images_out: List[dict] = []
        for idx, (img_name, pil_img) in enumerate((marker_images or {}).items()):
            if not isinstance(pil_img, Image.Image):
                continue
            width, height = pil_img.size
            if width < 48 or height < 48:
                continue
            out_path = os.path.join(images_dir, f"pdf_{idx:03d}.png")
            converted = pil_img.convert("RGBA") if pil_img.mode not in ("RGB", "RGBA") else pil_img
            converted.save(out_path, format="PNG")
            token = f"{{{{IMG_{len(images_out)}}}}}"
            md_text = md_text.replace(f"({img_name})", f"({token})")
            md_text = re.sub(r"!\[[^\]]*\]\(" + re.escape(token) + r"\)", token, md_text)
            images_out.append(
                {
                    "token": token,
                    "filePath": out_path,
                    "alt": img_name,
                }
            )

        return {
            "engine": "marker-pdf",
            "markdown": strip_page_numbers(md_text),
            "images": images_out,
        }
    except Exception as exc:
        sys.stderr.write(f"[pdf_ocr_extract] marker-pdf unavailable or failed ({exc}); using PyMuPDF/OCR.\n")
        return None


def extract_pdf_pymupdf_ocr(file_path: str, images_dir: str, title: str) -> dict:
    import pymupdf
    import pymupdf4llm
    import pytesseract
    from PIL import Image

    os.makedirs(images_dir, exist_ok=True)
    doc = pymupdf.open(file_path)

    images_out: List[dict] = []
    seen_xrefs = set()

    # Extract embedded figures in reading order across pages
    page_image_tokens: dict[int, List[str]] = {}
    for page_idx in range(len(doc)):
        page = doc[page_idx]
        tokens_for_page: List[str] = []
        for img_info in page.get_images(full=True):
            xref = img_info[0]
            if xref in seen_xrefs:
                continue
            seen_xrefs.add(xref)
            try:
                base_image = doc.extract_image(xref)
                raw_bytes = base_image.get("image")
                if not raw_bytes or len(raw_bytes) < 100:
                    continue
                with Image.open(io.BytesIO(raw_bytes)) as pil_img:
                    width, height = pil_img.size
                    if width < 64 or height < 64:
                        continue
                    out_path = os.path.join(images_dir, f"pdf_{len(images_out):03d}.png")
                    converted = pil_img.convert("RGBA") if pil_img.mode not in ("RGB", "RGBA") else pil_img
                    converted.save(out_path, format="PNG")
                    token = f"{{{{IMG_{len(images_out)}}}}}"
                    images_out.append(
                        {
                            "token": token,
                            "filePath": out_path,
                            "alt": f"Page {page_idx + 1} figure",
                        }
                    )
                    tokens_for_page.append(token)
            except Exception:
                continue
        if tokens_for_page:
            page_image_tokens[page_idx] = tokens_for_page

    md_text = ""
    try:
        md_text = pymupdf4llm.to_markdown(doc, write_images=False) or ""
    except Exception:
        md_text = ""

    md_text = strip_page_numbers(md_text)

    # If PDF has sparse/no selectable text (scanned PDF), run Tesseract OCR per page
    if len(re.sub(r"\s+", "", md_text)) < 40:
        ocr_sections: List[str] = []
        for page_idx in range(len(doc)):
            page = doc[page_idx]
            pix = page.get_pixmap(dpi=200, alpha=False)
            with Image.open(io.BytesIO(pix.tobytes("png"))) as pil_img:
                ocr_text = (pytesseract.image_to_string(pil_img) or "").strip()
            page_block: List[str] = []
            if len(doc) > 1:
                page_block.append(f"## Page {page_idx + 1}")
            if ocr_text:
                page_block.append(ocr_text)
            if page_idx in page_image_tokens:
                page_block.extend(page_image_tokens[page_idx])
            elif not ocr_text:
                # Preserve rendered scanned page image if OCR yielded no text
                out_path = os.path.join(images_dir, f"pdf_{len(images_out):03d}.png")
                pix.save(out_path)
                token = f"{{{{IMG_{len(images_out)}}}}}"
                images_out.append(
                    {
                        "token": token,
                        "filePath": out_path,
                        "alt": f"Scanned page {page_idx + 1}",
                    }
                )
                page_block.append(token)
            if page_block:
                ocr_sections.append("\n\n".join(page_block))
        md_text = "\n\n".join(ocr_sections)
    else:
        # Append extracted figure tokens cleanly after text if pymupdf4llm didn't embed them
        all_tokens = [tok for page_idx in sorted(page_image_tokens) for tok in page_image_tokens[page_idx]]
        if all_tokens:
            md_text = f"{md_text}\n\n" + "\n\n".join(all_tokens)

    doc.close()

    if not re.match(r"^#\s+", md_text):
        md_text = f"# {title}\n\n{md_text}".strip()

    return {
        "title": title,
        "engine": "pymupdf-ocr",
        "markdown": strip_page_numbers(md_text),
        "images": images_out,
    }


def extract_scanned_image_ocr(file_path: str, images_dir: str, title: str) -> dict:
    import pytesseract
    from PIL import Image

    os.makedirs(images_dir, exist_ok=True)
    with Image.open(file_path) as pil_img:
        ocr_text = (pytesseract.image_to_string(pil_img) or "").strip()
        out_path = os.path.join(images_dir, "scan_000.png")
        converted = pil_img.convert("RGBA") if pil_img.mode not in ("RGB", "RGBA") else pil_img
        converted.save(out_path, format="PNG")

    token = "{{IMG_0}}"
    sections = [f"# {title}"]
    if ocr_text:
        sections.append(ocr_text)
    sections.append(token)

    return {
        "title": title,
        "engine": "tesseract-ocr",
        "markdown": "\n\n".join(sections),
        "images": [
            {
                "token": token,
                "filePath": out_path,
                "alt": f"Scanned document ({title})",
            }
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract Markdown and images from PDF or scanned image.")
    parser.add_argument("--file", required=True)
    parser.add_argument("--images-dir", required=True)
    parser.add_argument("--title", default="")
    args = parser.parse_args()

    file_path = os.path.abspath(args.file)
    if not os.path.isfile(file_path):
        sys.stderr.write(f"Input document not found: {file_path}\n")
        return 2

    base_name = os.path.splitext(os.path.basename(file_path))[0]
    title = args.title.strip() or base_name or "Document"
    ext = os.path.splitext(file_path)[1].lower()

    import contextlib

    real_stdout = sys.stdout
    try:
        with contextlib.redirect_stdout(sys.stderr):
            if ext == ".pdf":
                marker_result = try_marker_pdf(file_path, args.images_dir)
                if marker_result:
                    if not re.match(r"^#\s+", marker_result["markdown"]):
                        marker_result["markdown"] = f"# {title}\n\n{marker_result['markdown']}".strip()
                    marker_result["title"] = title
                    payload = marker_result
                else:
                    payload = extract_pdf_pymupdf_ocr(file_path, args.images_dir, title)
            else:
                payload = extract_scanned_image_ocr(file_path, args.images_dir, title)

        real_stdout.write(json.dumps(payload, ensure_ascii=False))
        real_stdout.flush()
        return 0
    except Exception as exc:
        sys.stderr.write(f"Document extraction failed: {exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
